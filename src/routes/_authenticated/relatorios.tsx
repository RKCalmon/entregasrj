import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TrendingUp, Package, Trophy, Wallet, Eye, ClipboardList, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FechamentoCaixaDialog } from "@/components/FechamentoCaixaDialog";
import { ReciboDialog } from "@/components/ReciboDialog";
import { ReportActions } from "@/components/ReportActions";
import { calcularTotaisEstoque } from "@/lib/estoque-report";
import { vendaConcluida } from "@/lib/venda-concluida";
import { buscarEquipeResumoParaNomes, nomesPorFuncionario } from "@/lib/equipe-resumo";
import { hojeSaoPaulo, inicioDoMesSaoPaulo, periodoSaoPaulo } from "@/lib/data-sp";
import { buscarCaixasFechados, relatorioVendasPeriodo } from "@/lib/caixa-rpc";
import { tituloDaComanda } from "@/lib/comanda-titulo";

export const Route = createFileRoute("/_authenticated/relatorios")({
  head: () => ({ meta: [
    { title: "Relatórios — Entregas.net.br" },
    { name: "description", content: "Relatórios de vendas, estoque a custo e venda, caixas e clientes do Entregas.net.br." },
    { property: "og:title", content: "Relatórios — Entregas.net.br" },
    { property: "og:description", content: "Consulte vendas, estoque a custo e venda, caixas e clientes do estabelecimento." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: RelatoriosPage,
});

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** `YYYY-MM-DD` → `DD/MM/YYYY`, sem passar por Date (que leria a data em UTC). */
const dataBR = (d: string) => d.split("-").reverse().join("/");

function RelatoriosPage() {
  // Datas de São Paulo, inclusive o "hoje" padrão.
  const [de, setDe] = useState(inicioDoMesSaoPaulo);
  const [ate, setAte] = useState(hojeSaoPaulo);
  const [verCaixaId, setVerCaixaId] = useState<string | null>(null);
  const [reciboId, setReciboId] = useState<string | null>(null);

  // Limites do período em São Paulo para as listas de detalhe: >= ini e < fim (meia-noite do dia seguinte).
  const periodoValido = !!de && !!ate && de <= ate;
  const periodo = useMemo(() => {
    if (!periodoValido) return { ini: "", fim: "" };
    const p = periodoSaoPaulo(de, ate);
    return { ini: p.ini, fim: p.fimExclusivo };
  }, [de, ate, periodoValido]);

  // Vendas no período (entregas só contam quando status=entregue)
  const { data: vendas = [], isLoading: lVendas } = useQuery({
    queryKey: ["rel-vendas", periodo.ini, periodo.fim],
    enabled: periodoValido,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("vendas")
        .select("id, numero, tipo, total, taxa_servico, forma_pagamento, finalizada_em, cliente_id, clientes(nome), entrega:entregas(status)")
        .eq("status", "finalizada")
        .gte("finalizada_em", periodo.ini)
        .lt("finalizada_em", periodo.fim)
        .order("finalizada_em", { ascending: false });
      if (error) throw error;
      return (data ?? []).filter(vendaConcluida);
    },
  });

  // Totais do período calculados no banco (relatorio_vendas_periodo), com as formas pelas partes
  // do pagamento: a venda dividida entra em cada forma que usou.
  const { data: relVendas, error: erroRelVendas } = useQuery({
    queryKey: ["rel-vendas-totais", de, ate],
    enabled: periodoValido,
    queryFn: () => relatorioVendasPeriodo(de, ate),
  });
  const totaisVendas = useMemo(() => {
    const porPag: Record<string, number> = {};
    for (const [forma, valor] of Object.entries(relVendas?.por_forma ?? {})) if (valor !== 0) porPag[forma] = valor;
    return {
      total: relVendas?.total ?? 0, ticket: relVendas?.ticket ?? 0, qtd: relVendas?.qtd ?? 0,
      porTipo: relVendas?.por_tipo ?? { balcao: 0, mesa: 0, entrega: 0 }, porPag, taxaServico: relVendas?.taxa_servico ?? 0,
    };
  }, [relVendas]);

  // Estoque
  const { data: produtos = [], isLoading: lEstoque } = useQuery({
    queryKey: ["rel-estoque"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("produtos")
        .select("id, codigo, descricao, estoque_atual, estoque_minimo, preco_custo, preco_venda, preco_loja, ativo, categorias(nome)")
        .order("descricao");
      if (error) throw error;
      return data ?? [];
    },
  });

  const totaisEstoque = useMemo(() => calcularTotaisEstoque(produtos), [produtos]);

  // Ranking de clientes no período
  const ranking = useMemo(() => {
    const map = new Map<string, { nome: string; total: number; qtd: number }>();
    for (const v of vendas as any[]) {
      if (!v.cliente_id) continue;
      const nome = v.clientes?.nome ?? "Cliente";
      const cur = map.get(v.cliente_id) ?? { nome, total: 0, qtd: 0 };
      cur.total += Number(v.total);
      cur.qtd += 1;
      map.set(v.cliente_id, cur);
    }
    return [...map.entries()]
      .map(([id, x]) => ({ id, ...x }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 20);
  }, [vendas]);

  // Caixas fechados no período (por data de fechamento)
  // Esperado (só dinheiro), contado e a diferença congelada no resumo do fechamento (0060).
  const { data: caixas = [], isLoading: lCaixas } = useQuery({
    queryKey: ["rel-caixas", periodo.ini, periodo.fim],
    enabled: periodoValido,
    queryFn: () => buscarCaixasFechados(periodo.ini, periodo.fim),
  });

  // Comandas (vendas tipo=mesa) fechadas no período
  const { data: comandas = [], isLoading: lComandas } = useQuery({
    queryKey: ["rel-comandas", periodo.ini, periodo.fim],
    enabled: periodoValido,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("vendas")
        .select("id, numero, mesa_numero, comanda_nome, total, finalizada_em, forma_pagamento, cliente:clientes(nome)")
        .eq("tipo", "mesa")
        .eq("status", "finalizada")
        .gte("finalizada_em", periodo.ini)
        .lt("finalizada_em", periodo.fim)
        .order("finalizada_em", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  // Entregas concluídas (status=entregue) no período
  const { data: entregasRel = [], isLoading: lEntregas } = useQuery({
    queryKey: ["rel-entregas", periodo.ini, periodo.fim],
    enabled: periodoValido,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("entregas")
        .select("id, status, entregue_em, created_at, destinatario, entregador_id, venda:vendas!inner(id, numero, total, forma_pagamento, finalizada_em, cliente:clientes(nome))")
        .eq("status", "entregue")
        .gte("entregue_em", periodo.ini)
        .lt("entregue_em", periodo.fim)
        .order("entregue_em", { ascending: false });
      if (error) throw error;
      // A equipe não lê funcionarios (0051): o nome do entregador vem de equipe_resumo.
      const nomes = nomesPorFuncionario(await buscarEquipeResumoParaNomes());
      return (data ?? []).map((e) => ({ ...e, entregador: e.entregador_id ? { nome: nomes.get(e.entregador_id) ?? null } : null }));
    },
  });

  return (
    <div>
      <PageHeader
        title="Relatórios"
        description="Vendas por período, estoque atual e melhores clientes."
      />

      <Card className="mb-4">
        <CardContent className="p-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label className="text-xs">De</Label>
            <Input type="date" value={de} onChange={(e) => setDe(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Até</Label>
            <Input type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
          </div>
          <div className="text-sm text-muted-foreground ml-auto">
            Datas no horário de Brasília. Período aplicado às abas <strong>Vendas</strong>, <strong>Caixas</strong>, <strong>Comandas</strong>, <strong>Entregas</strong> e <strong>Clientes</strong>.
          </div>
          {!periodoValido && <p className="w-full text-sm text-destructive">Período inválido: a data final é anterior à inicial.</p>}
          {periodoValido && erroRelVendas && <p className="w-full text-sm text-destructive">{erroRelVendas instanceof Error ? erroRelVendas.message : "Não foi possível calcular as vendas do período."}</p>}
        </CardContent>
      </Card>

      <Tabs defaultValue="vendas">
        <TabsList>
          <TabsTrigger value="vendas"><TrendingUp className="h-4 w-4 mr-1" /> Vendas</TabsTrigger>
          <TabsTrigger value="caixas"><Wallet className="h-4 w-4 mr-1" /> Caixas</TabsTrigger>
          <TabsTrigger value="comandas"><ClipboardList className="h-4 w-4 mr-1" /> Comandas</TabsTrigger>
          <TabsTrigger value="entregas"><Truck className="h-4 w-4 mr-1" /> Entregas</TabsTrigger>
          <TabsTrigger value="estoque"><Package className="h-4 w-4 mr-1" /> Estoque</TabsTrigger>
          <TabsTrigger value="clientes"><Trophy className="h-4 w-4 mr-1" /> Melhores Clientes</TabsTrigger>
        </TabsList>

        <TabsContent value="vendas" className="space-y-4">
          <div className="flex justify-end">
            <ReportActions buildSpec={() => ({
              title: "Relatório de Vendas",
              subtitle: `Período ${dataBR(de)} a ${dataBR(ate)}`,
              columns: [
                { header: "#", accessor: (v: any) => `#${v.numero}`, width: 6 },
                { header: "Data", accessor: (v: any) => v.finalizada_em ? new Date(v.finalizada_em).toLocaleString("pt-BR") : "-", width: 18 },
                { header: "Tipo", accessor: (v: any) => v.tipo, width: 8 },
                { header: "Cliente", accessor: (v: any) => v.clientes?.nome ?? "-" },
                { header: "Pagto", accessor: (v: any) => v.forma_pagamento ?? "-", width: 10 },
                { header: "Total", accessor: (v: any) => brl(Number(v.total)), align: "right", width: 12 },
              ],
              rows: vendas,
              footer: [
                { label: "Qtd. vendas", value: String(totaisVendas.qtd) },
                { label: "Faturamento", value: brl(totaisVendas.total) },
                { label: "Ticket médio", value: brl(totaisVendas.ticket) },
                ...(totaisVendas.taxaServico > 0 ? [{ label: "Taxa de serviço (10%)", value: brl(totaisVendas.taxaServico) }] : []),
                { label: "Balcão", value: brl(totaisVendas.porTipo.balcao) },
                { label: "Mesa", value: brl(totaisVendas.porTipo.mesa) },
                { label: "Entrega", value: brl(totaisVendas.porTipo.entrega) },
                ...Object.entries(totaisVendas.porPag).map(([k, v]) => ({ label: k, value: brl(v) })),
              ],
            })} />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">Qtd. vendas</div>
              <div className="text-2xl font-bold">{totaisVendas.qtd}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">Faturamento</div>
              <div className="text-2xl font-bold text-success">{brl(totaisVendas.total)}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">Ticket médio</div>
              <div className="text-2xl font-bold">{brl(totaisVendas.ticket)}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">Formas de pagamento</div>
              <div className="text-xs mt-1 space-y-0.5">
                {Object.entries(totaisVendas.porPag).map(([k, v]) => (
                  <div key={k} className="flex justify-between">
                    <span className="capitalize">{k}</span><strong>{brl(v)}</strong>
                  </div>
                ))}
                {totaisVendas.taxaServico > 0 && (
                  <div className="flex justify-between border-t pt-0.5 mt-0.5">
                    <span>Taxa de serviço (10%)</span><strong>{brl(totaisVendas.taxaServico)}</strong>
                  </div>
                )}
                {Object.keys(totaisVendas.porPag).length === 0 && <span className="text-muted-foreground">—</span>}
              </div>
            </CardContent></Card>
          </div>

          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Data</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Pagamento</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lVendas && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
                  {!lVendas && vendas.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Sem vendas no período.</TableCell></TableRow>}
                  {(vendas as any[]).map((v) => (
                    <TableRow key={v.id}>
                      <TableCell className="font-mono text-xs">#{v.numero}</TableCell>
                      <TableCell className="text-xs">{v.finalizada_em ? new Date(v.finalizada_em).toLocaleString("pt-BR") : "-"}</TableCell>
                      <TableCell className="capitalize">{v.tipo}</TableCell>
                      <TableCell>{v.clientes?.nome ?? "-"}</TableCell>
                      <TableCell className="capitalize">{v.forma_pagamento ?? "-"}</TableCell>
                      <TableCell className="text-right font-semibold">{brl(Number(v.total))}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="caixas" className="space-y-4">
          <div className="flex justify-end">
            <ReportActions buildSpec={() => ({
              title: "Relatório de Caixas",
              subtitle: `Período ${dataBR(de)} a ${dataBR(ate)}`,
              columns: [
                { header: "Nº", accessor: (c: any) => c.numero_dia ?? "-", width: 4 },
                { header: "Abertura", accessor: (c: any) => c.aberto_em ? new Date(c.aberto_em).toLocaleString("pt-BR") : "-", width: 18 },
                { header: "Fechamento", accessor: (c: any) => c.fechado_em ? new Date(c.fechado_em).toLocaleString("pt-BR") : "-", width: 18 },
                { header: "Troco", accessor: (c: any) => brl(Number(c.valor_abertura ?? 0)), align: "right", width: 10 },
                { header: "Esperado", accessor: (c: any) => brl(Number(c.valor_esperado ?? 0)), align: "right", width: 12 },
                { header: "Contado", accessor: (c: any) => brl(Number(c.valor_fechamento ?? 0)), align: "right", width: 12 },
                { header: "Diferença", accessor: (c: any) => (c.diferenca == null ? "-" : brl(c.diferenca)), align: "right", width: 12 },
              ],
              rows: caixas,
            })} />
          </div>
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Data</TableHead>
                    <TableHead>Nº</TableHead>
                    <TableHead>Abertura</TableHead>
                    <TableHead>Fechamento</TableHead>
                    <TableHead className="text-right">Abertura (troco)</TableHead>
                    <TableHead className="text-right">Esperado</TableHead>
                    <TableHead className="text-right">Contado</TableHead>
                    <TableHead className="text-right">Diferença</TableHead>
                    <TableHead className="w-20"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lCaixas && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
                  {!lCaixas && caixas.length === 0 && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground">Nenhum caixa fechado no período.</TableCell></TableRow>}
                  {caixas.map((c) => {
                    const dif = c.diferenca;
                    return (
                      <TableRow key={c.id}>
                        <TableCell className="text-xs">{c.fechado_em ? new Date(c.fechado_em).toLocaleDateString("pt-BR") : "-"}</TableCell>
                        <TableCell className="font-bold">{c.numero_dia ?? "-"}</TableCell>
                        <TableCell className="text-xs">{c.aberto_em ? new Date(c.aberto_em).toLocaleString("pt-BR") : "-"}</TableCell>
                        <TableCell className="text-xs">{c.fechado_em ? new Date(c.fechado_em).toLocaleString("pt-BR") : "-"}</TableCell>
                        <TableCell className="text-right">{brl(Number(c.valor_abertura ?? 0))}</TableCell>
                        <TableCell className="text-right">{brl(Number(c.valor_esperado ?? 0))}</TableCell>
                        <TableCell className="text-right">{brl(Number(c.valor_fechamento ?? 0))}</TableCell>
                        <TableCell className={`text-right font-semibold ${dif != null && dif < 0 ? "text-destructive" : dif != null && dif > 0 ? "text-success" : ""}`}>{dif == null ? "-" : brl(dif)}</TableCell>
                        <TableCell>
                          <Button size="sm" variant="outline" onClick={() => setVerCaixaId(c.id)}>
                            <Eye className="h-3 w-3 mr-1" /> Ver
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="comandas" className="space-y-4">
          <div className="flex justify-end">
            <ReportActions buildSpec={() => ({
              title: "Relatório de Comandas",
              subtitle: `Período ${dataBR(de)} a ${dataBR(ate)}`,
              columns: [
                { header: "#", accessor: (c: any) => `#${c.numero}`, width: 6 },
                { header: "Data", accessor: (c: any) => c.finalizada_em ? new Date(c.finalizada_em).toLocaleString("pt-BR") : "-", width: 18 },
                { header: "Mesa/Cliente", accessor: (c: any) => tituloDaComanda({ ...c, cliente: c.cliente ?? { nome: "—" } }) },
                { header: "Pagto", accessor: (c: any) => c.forma_pagamento ?? "-", width: 10 },
                { header: "Total", accessor: (c: any) => brl(Number(c.total ?? 0)), align: "right", width: 12 },
              ],
              rows: comandas,
            })} />
          </div>
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Data fechamento</TableHead>
                    <TableHead>Mesa / Cliente</TableHead>
                    <TableHead>Pagamento</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lComandas && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
                  {!lComandas && comandas.length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Nenhuma comanda fechada no período.</TableCell></TableRow>}
                  {(comandas as any[]).map((c) => (
                    <TableRow key={c.id} className="cursor-pointer hover:bg-accent" onClick={() => setReciboId(c.id)}>
                      <TableCell className="font-mono text-xs">#{c.numero}</TableCell>
                      <TableCell className="text-xs">{c.finalizada_em ? new Date(c.finalizada_em).toLocaleString("pt-BR") : "-"}</TableCell>
                      <TableCell>{tituloDaComanda({ ...c, cliente: c.cliente ?? { nome: "—" } })}</TableCell>
                      <TableCell className="capitalize">{c.forma_pagamento ?? "-"}</TableCell>
                      <TableCell className="text-right font-semibold">{brl(Number(c.total ?? 0))}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="entregas" className="space-y-4">
          <div className="flex justify-end">
            <ReportActions buildSpec={() => ({
              title: "Relatório de Entregas",
              subtitle: `Período ${dataBR(de)} a ${dataBR(ate)}`,
              columns: [
                { header: "#", accessor: (e: any) => `#${e.venda?.numero ?? "-"}`, width: 6 },
                { header: "Data", accessor: (e: any) => e.entregue_em ? new Date(e.entregue_em).toLocaleString("pt-BR") : "-", width: 18 },
                { header: "Cliente", accessor: (e: any) => e.venda?.cliente?.nome ?? e.destinatario ?? "—" },
                { header: "Entregador", accessor: (e: any) => e.entregador?.nome ?? "—", width: 16 },
                { header: "Total", accessor: (e: any) => brl(Number(e.venda?.total ?? 0)), align: "right", width: 12 },
              ],
              rows: entregasRel,
            })} />
          </div>
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Data entrega</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Entregador</TableHead>
                    <TableHead>Pagamento</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lEntregas && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
                  {!lEntregas && entregasRel.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Nenhuma entrega concluída no período.</TableCell></TableRow>}
                  {(entregasRel as any[]).map((e) => (
                    <TableRow key={e.id} className="cursor-pointer hover:bg-accent" onClick={() => setReciboId(e.venda?.id)}>
                      <TableCell className="font-mono text-xs">#{e.venda?.numero}</TableCell>
                      <TableCell className="text-xs">{e.entregue_em ? new Date(e.entregue_em).toLocaleString("pt-BR") : "-"}</TableCell>
                      <TableCell>{e.venda?.cliente?.nome ?? e.destinatario ?? "—"}</TableCell>
                      <TableCell>{e.entregador?.nome ?? "—"}</TableCell>
                      <TableCell className="capitalize">{e.venda?.forma_pagamento ?? "-"}</TableCell>
                      <TableCell className="text-right font-semibold">{brl(Number(e.venda?.total ?? 0))}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>




        <TabsContent value="estoque" className="space-y-4">
          <div className="flex justify-end">
            <ReportActions buildSpec={() => ({
              title: "Relatório de Estoque",
              columns: [
                { header: "Código", accessor: (p: any) => p.codigo ?? "-", width: 8 },
                { header: "Produto", accessor: (p: any) => p.descricao ?? "-" },
                { header: "Categoria", accessor: (p: any) => p.categorias?.nome ?? "-", width: 16 },
                { header: "Atual", accessor: (p: any) => String(Number(p.estoque_atual ?? 0)), align: "right", width: 8 },
                { header: "Mínimo", accessor: (p: any) => String(Number(p.estoque_minimo ?? 0)), align: "right", width: 8 },
                { header: "CUSTO", accessor: (p: any) => brl(Number(p.preco_custo ?? 0)), align: "right", width: 12 },
                { header: "VENDA ESTOQUE", accessor: (p: any) => brl(Number(p.preco_venda ?? 0)), align: "right", width: 14 },
                { header: "VENDA LOJA", accessor: (p: any) => brl(Number(p.preco_loja ?? 0)), align: "right", width: 14 },
              ],
              rows: produtos,
              footer: [
                { label: "Produtos cadastrados", value: String(produtos.length) },
                { label: "Valor em estoque (custo)", value: brl(totaisEstoque.valorCusto) },
                { label: "Valor em estoque (VENDA ESTOQUE)", value: brl(totaisEstoque.valorEstoque) },
                { label: "Valor em estoque (venda loja)", value: brl(totaisEstoque.valorLoja) },
                { label: "Abaixo do mínimo", value: String(totaisEstoque.abaixo) },
              ],
            })} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">Produtos cadastrados</div>
              <div className="text-2xl font-bold">{produtos.length}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">Valor em estoque (custo)</div>
              <div className="text-2xl font-bold break-words">{brl(totaisEstoque.valorCusto)}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">Valor em estoque (VENDA ESTOQUE)</div>
              <div className="text-2xl font-bold break-words">{brl(totaisEstoque.valorEstoque)}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">Valor em estoque (venda loja)</div>
              <div className="text-2xl font-bold text-success break-words">{brl(totaisEstoque.valorLoja)}</div>
            </CardContent></Card>
            <Card><CardContent className="p-4">
              <div className="text-xs text-muted-foreground">Abaixo do mínimo</div>
              <div className="text-2xl font-bold text-warning">{totaisEstoque.abaixo}</div>
            </CardContent></Card>
          </div>

          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Código</TableHead>
                    <TableHead>Produto</TableHead>
                    <TableHead>Categoria</TableHead>
                    <TableHead className="text-right">Atual</TableHead>
                    <TableHead className="text-right">Mínimo</TableHead>
                    <TableHead className="text-right">CUSTO</TableHead>
                    <TableHead className="text-right">VENDA ESTOQUE</TableHead>
                    <TableHead className="text-right">VENDA LOJA</TableHead>
                    <TableHead className="text-right">Valor total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lEstoque && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
                  {(produtos as any[]).map((p) => {
                    const abaixo = Number(p.estoque_atual ?? 0) <= Number(p.estoque_minimo ?? 0);
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="font-mono text-xs">{p.codigo}</TableCell>
                        <TableCell className="font-medium">{p.descricao}</TableCell>
                        <TableCell>{p.categorias?.nome ?? "-"}</TableCell>
                        <TableCell className={`text-right ${abaixo ? "text-warning font-semibold" : ""}`}>
                          {Number(p.estoque_atual ?? 0)}
                        </TableCell>
                        <TableCell className="text-right">{Number(p.estoque_minimo ?? 0)}</TableCell>
                        <TableCell className="text-right">{brl(Number(p.preco_custo ?? 0))}</TableCell>
                        <TableCell className="text-right">{brl(Number(p.preco_venda ?? 0))}</TableCell>
                        <TableCell className="text-right">{brl(Number(p.preco_loja ?? 0))}</TableCell>
                        <TableCell className="text-right font-semibold">
                          {brl(Number(p.estoque_atual ?? 0) * Number(p.preco_loja ?? 0))}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="clientes" className="space-y-4">
          <div className="flex justify-end">
            <ReportActions buildSpec={() => ({
              title: "Melhores Clientes",
              subtitle: `Período ${dataBR(de)} a ${dataBR(ate)}`,
              columns: [
                { header: "#", accessor: (_r: any, ) => "", width: 4 },
                { header: "Cliente", accessor: (r: any) => r.nome },
                { header: "Compras", accessor: (r: any) => String(r.qtd), align: "right", width: 8 },
                { header: "Total", accessor: (r: any) => brl(r.total), align: "right", width: 12 },
                { header: "Ticket médio", accessor: (r: any) => brl(r.total / r.qtd), align: "right", width: 14 },
              ],
              rows: ranking.map((r, i) => ({ ...r, __i: i + 1 })),
            })} />
          </div>
          <Card>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">#</TableHead>
                    <TableHead>Cliente</TableHead>
                    <TableHead className="text-right">Compras</TableHead>
                    <TableHead className="text-right">Total gasto</TableHead>
                    <TableHead className="text-right">Ticket médio</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ranking.length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Sem vendas com cliente identificado no período.</TableCell></TableRow>}
                  {ranking.map((r, i) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-bold">{i + 1}</TableCell>
                      <TableCell className="font-medium">{r.nome}</TableCell>
                      <TableCell className="text-right">{r.qtd}</TableCell>
                      <TableCell className="text-right font-semibold text-success">{brl(r.total)}</TableCell>
                      <TableCell className="text-right">{brl(r.total / r.qtd)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <FechamentoCaixaDialog
        sessaoId={verCaixaId}
        open={!!verCaixaId}
        onClose={() => setVerCaixaId(null)}
      />
      <ReciboDialog vendaId={reciboId} onClose={() => setReciboId(null)} />
    </div>
  );
}
