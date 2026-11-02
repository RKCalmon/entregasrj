import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { FechamentoCaixaDialog } from "@/components/FechamentoCaixaDialog";
import { TotalizacaoVendasDialog } from "@/components/TotalizacaoVendasDialog";
import { ComandasPendentesDialog } from "@/components/ComandasPendentesDialog";
import { EntregasPendentesDialog } from "@/components/EntregasPendentesDialog";
import { VendaEditor } from "@/components/VendaEditor";
import { ReciboDialog } from "@/components/ReciboDialog";
import { CashCorrectionDialog } from "@/components/CashCorrectionDialog";
import type { CorrectionTarget } from "@/lib/cash-correction-rules";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { supabase } from "@/integrations/supabase/client";
import { useCaixaAberto } from "@/hooks/useCaixaAberto";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { DoorOpen, DoorClosed, ArrowDownCircle, ArrowUpCircle, Wallet, Printer, Pencil, Trash2 } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { format } from "date-fns";
import { useEmpresa } from "@/hooks/useEmpresa";
import { printThermal, row, center, sep, dotted, money, COLS } from "@/lib/thermalPrint";
import { CurrencyInput } from "@/components/CurrencyInput";
import { ptBR } from "date-fns/locale";

export const Route = createFileRoute("/_authenticated/caixa")({
  head: () => ({ meta: [
    { title: "Caixa — Entregas.net.br" },
    { name: "description", content: "Controle do caixa do estabelecimento, movimentos e relatórios de fechamento." },
    { property: "og:title", content: "Caixa — Entregas.net.br" },
    { property: "og:description", content: "Controle do caixa do estabelecimento, movimentos e relatórios de fechamento." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: CaixaPage,
});

const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function CaixaPage() {
  const qc = useQueryClient();
  const { depositoId } = useDepositoAtual();
  const navigate = useNavigate();
  const { data: caixa, isLoading } = useCaixaAberto();
  const { data: empresa } = useEmpresa();
  const [abrirValor, setAbrirValor] = useState("0");
  const [abrirObs, setAbrirObs] = useState("");
  const [fechValor, setFechValor] = useState("");
  const [fechObs, setFechObs] = useState("");
  const [movTipo, setMovTipo] = useState<"sangria" | "suprimento">("sangria");
  const [movValor, setMovValor] = useState("");
  const [movDesc, setMovDesc] = useState("");
  const [loading, setLoading] = useState(false);
  const [relatorioSessaoId, setRelatorioSessaoId] = useState<string | null>(null);
  const [reciboVendaId, setReciboVendaId] = useState<string | null>(null);
  const [mostrarTotalizacao, setMostrarTotalizacao] = useState(false);
  const [mostrarPendentes, setMostrarPendentes] = useState(false);
  const [mostrarEntregasPendentes, setMostrarEntregasPendentes] = useState(false);
  const [comandaEditandoId, setComandaEditandoId] = useState<string | null>(null);
  const [correctionTarget, setCorrectionTarget] = useState<CorrectionTarget | null>(null);

  const { data: movimentos = [] } = useQuery({
    queryKey: ["caixa_movimentos", caixa?.id],
    enabled: !!caixa?.id,
    queryFn: async () => {
      if (!caixa) return [];
      const { data } = await supabase
        .from("caixa_movimentos")
        .select("*")
        .eq("sessao_id", caixa.id)
        .order("created_at", { ascending: false });
      return data ?? [];
    },
  });

  const { data: vendasSessao = [] } = useQuery({
    queryKey: ["caixa_vendas_sessao", caixa?.id],
    enabled: !!caixa?.id,
    queryFn: async () => {
      if (!caixa) return [];
      const { data } = await supabase
        .from("vendas")
        .select("id, numero, total, forma_pagamento, status, taxa_servico, taxa_entrega, tipo, finalizada_em, created_at, cliente_id, clientes(nome), entregas(status)")
        .eq("sessao_caixa_id", caixa.id)
        .eq("status", "finalizada");
      // Entregas só contam quando status = 'entregue'
      return (data ?? []).filter((v: any) => {
        if (v.tipo !== "entrega") return true;
        const ent = Array.isArray(v.entregas) ? v.entregas[0] : v.entregas;
        return ent?.status === "entregue";
      });
    },
  });

  const { data: comandasAbertas = [] } = useQuery({
    queryKey: ["comandas_abertas_caixa_check"],
    queryFn: async () => {
      const { data } = await supabase
        .from("vendas")
        .select("id, numero, mesa_numero, total, subtotal, cliente:clientes(nome), itens:venda_itens(quantidade, preco_unitario)")
        .eq("tipo", "mesa")
        .eq("status", "aberta")
        .order("mesa_numero", { ascending: true });
      return (data ?? []).filter((v: any) => {
        const subtotal = (v.itens ?? []).reduce((s: number, i: any) => s + Number(i.quantidade) * Number(i.preco_unitario), 0);
        return subtotal > 0 || Number(v.total ?? 0) > 0;
      });
    },
  });

  const { data: entregasPendentes = [] } = useQuery({
    queryKey: ["entregas_pendentes_caixa_check"],
    queryFn: async () => {
      const { data } = await supabase
        .from("entregas")
        .select("id, venda_id, status, destinatario, venda:vendas(numero, total)")
        .not("status", "in", "(entregue,cancelada)")
        .order("created_at", { ascending: false });
      return (data ?? []).map((e: any) => ({
        id: e.id,
        venda_id: e.venda_id,
        status: e.status,
        destinatario: e.destinatario,
        numero: e.venda?.numero ?? null,
        total: e.venda?.total ?? 0,
      }));
    },
  });
  const { data: abertoPor } = useQuery({
    queryKey: ["profile_nome", caixa?.aberto_por],
    enabled: !!caixa?.aberto_por,
    queryFn: async () => {
      if (!caixa) return null;
      const { data } = await supabase
        .from("profiles")
        .select("nome")
        .eq("id", caixa.aberto_por)
        .maybeSingle();
      return data?.nome ?? null;
    },
  });


  const allowedVendaIds = new Set((vendasSessao as any[]).map((v) => v.id));

  const resumo = (() => {
    let vendas = 0, entradas = 0, saidas = 0;
    for (const m of movimentos as any[]) {
      if (m.tipo === "venda") {
        if (m.venda_id && !allowedVendaIds.has(m.venda_id)) continue;
        vendas += Number(m.valor);
      }
      else if (m.tipo === "entrada" || m.tipo === "suprimento") entradas += Number(m.valor);
      else if (m.tipo === "saida" || m.tipo === "sangria") saidas += Number(m.valor);
    }
    let taxaServico = 0, taxaEntrega = 0, vendasFiado = 0, vendasDinheiro = 0;
    let taxaServicoCount = 0, taxaEntregaCount = 0;

    for (const v of vendasSessao as any[]) {
      const taxa = Number(v.taxa_servico || 0);
      const totalVenda = Number(v.total || 0) + taxa;
      if (v.forma_pagamento === "fiado") {
        vendasFiado += totalVenda;
      } else {
        if (taxa > 0) taxaServicoCount += 1;
        if (Number(v.taxa_entrega || 0) > 0) taxaEntregaCount += 1;
        taxaServico += taxa;
        taxaEntrega += Number(v.taxa_entrega || 0);
        if (v.forma_pagamento === "dinheiro") vendasDinheiro += totalVenda;
      }

    }
    const faturamentoTotal = vendas + vendasFiado;
    // Saldo esperado em caixa considera SOMENTE vendas em dinheiro
    // (cartão de crédito, débito e pix não entram no valor contado em caixa).
    const esperado = Number(caixa?.valor_abertura ?? 0) + vendasDinheiro + entradas - saidas;
    return { vendas, entradas, saidas, esperado, taxaServico, taxaEntrega, taxaServicoCount, taxaEntregaCount, vendasFiado, vendasDinheiro, faturamentoTotal };
  })();

  async function abrirCaixa() {
    setLoading(true);
    const { error } = await supabase.rpc("abrir_caixa", {
      _valor_abertura: Number(abrirValor) || 0,
      _observacoes: abrirObs || undefined,
      _deposito_id: depositoId ?? undefined,
    });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success("Caixa aberto");
    setAbrirObs(""); setAbrirValor("0");
    qc.invalidateQueries({ queryKey: ["caixa_aberto"] });
  }

  async function fecharCaixa() {
    if (!caixa) return;
    const sessaoId = caixa.id;
    setLoading(true);
    const { error } = await supabase.rpc("fechar_caixa", {
      _sessao_id: sessaoId,
      _valor_fechamento: fechValor === "" ? resumo.esperado : Number(fechValor),
      _observacoes: fechObs || undefined,
    });
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success("Caixa fechado");
    setFechValor(""); setFechObs("");
    qc.invalidateQueries({ queryKey: ["caixa_aberto"] });
    qc.invalidateQueries({ queryKey: ["caixa_movimentos"] });
    setRelatorioSessaoId(sessaoId);
  }

  async function registrarMov() {
    if (!caixa || !movValor) return;
    setLoading(true);
    const { error } = await supabase.from("caixa_movimentos").insert({
      sessao_id: caixa.id,
      tipo: movTipo,
      valor: Number(movValor),
      descricao: movDesc || null,
    } as any);
    setLoading(false);
    if (error) return toast.error(error.message);
    toast.success("Movimento registrado");
    setMovValor(""); setMovDesc("");
    qc.invalidateQueries({ queryKey: ["caixa_movimentos"] });
  }

  function imprimirResumo() {
    if (!caixa) return;
    const porForma = new Map<string, { count: number; total: number }>();
    for (const v of vendasSessao as any[]) {
      const fp = (v.forma_pagamento || "—").toString();
      const cur = porForma.get(fp) ?? { count: 0, total: 0 };
      cur.count += 1;
      cur.total += Number(v.total || 0) + Number(v.taxa_servico || 0);
      porForma.set(fp, cur);
    }
    const totalDinheiroVendas = porForma.get("dinheiro")?.total ?? 0;
    const abertura = Number(caixa.valor_abertura || 0);
    const totalEmDinheiro = abertura + totalDinheiroVendas;
    const empresaNome = empresa?.nome_fantasia || empresa?.razao_social || "Empresa";

    const lines: string[] = [];
    lines.push(center(empresaNome.toUpperCase()));
    if (empresa?.cnpj) lines.push(center(`CNPJ ${empresa.cnpj}`));
    lines.push(sep("="));
    lines.push(center("RESUMO DE CAIXA"));
    lines.push(sep("="));
    lines.push(row("Abertura:", format(new Date(caixa.aberto_em), "dd/MM/yyyy HH:mm")));
    lines.push(row("Aberto por:", abertoPor || "—"));
    lines.push(row("Impresso em:", format(new Date(), "dd/MM/yyyy HH:mm")));
    lines.push(sep("-"));
    lines.push(row("Valor de abertura (troco):", money(abertura)));
    lines.push("");
    lines.push("VENDAS POR FORMA DE PAGAMENTO");
    lines.push(sep("-"));
    if (porForma.size === 0) {
      lines.push(row("Nenhuma venda finalizada", ""));
    } else {
      let totalVendas = 0;
      for (const [fp, info] of porForma) {
        const label = `${fp.toUpperCase()} (${info.count} venda${info.count > 1 ? "s" : ""})`;
        lines.push(row(label, money(info.total)));
        totalVendas += info.total;
      }
      if (resumo.taxaServico > 0) lines.push(row("(inclui Taxa de Serviço 10%)", money(resumo.taxaServico)));
      lines.push(sep("-"));
      lines.push(row("TOTAL DE VENDAS:", money(totalVendas)));
    }
    lines.push(dotted());
    lines.push(center("TAXAS"));
    lines.push(dotted());
    lines.push(row(`Taxa de Serviço recebida (${resumo.taxaServicoCount}):`, money(resumo.taxaServico)));
    lines.push(row(`Taxa de Entrega recebida (${resumo.taxaEntregaCount}):`, money(resumo.taxaEntrega)));

    lines.push("");
    lines.push("MOVIMENTOS DE CAIXA");
    lines.push(sep("-"));
    lines.push(row("Suprimentos / Entradas:", money(resumo.entradas)));
    lines.push(row("Sangrias / Saídas:", "-" + money(resumo.saidas)));
    lines.push("");
    lines.push("VALOR EM DINHEIRO NO CAIXA");
    lines.push(sep("-"));
    lines.push(row("Vendas em dinheiro:", money(totalDinheiroVendas)));
    lines.push(row("Abertura (troco):", money(abertura)));
    lines.push(row("Suprimentos:", money(resumo.entradas)));
    lines.push(row("Sangrias:", "-" + money(resumo.saidas)));
    lines.push(sep("-"));
    lines.push(row("TOTAL EM DINHEIRO:", money(totalEmDinheiro + resumo.entradas - resumo.saidas)));
    lines.push("");
    lines.push(sep("="));
    lines.push(row("SALDO ESPERADO EM CAIXA:", money(resumo.esperado)));
    lines.push(sep("="));
    lines.push("");
    lines.push(center("*** Fim do resumo ***"));

    printThermal(lines, "Resumo de Caixa", empresa);
  }

  if (isLoading) return <div className="p-6 text-muted-foreground">Carregando...</div>;

  return (
    <div>
      <PageHeader title="Caixa" description="Controle de abertura, sangrias, suprimentos e fechamento." />

      {!caixa ? (
        <Card className="max-w-xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><DoorOpen className="h-5 w-5" /> Abrir caixa</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label>Valor de abertura (troco)</Label>
              <CurrencyInput value={abrirValor} onChange={(n) => setAbrirValor(String(n))} />
            </div>
            <div>
              <Label>Observações</Label>
              <Textarea value={abrirObs} onChange={(e) => setAbrirObs(e.target.value)} />
            </div>
            <Button onClick={abrirCaixa} disabled={loading} className="w-full">Abrir caixa</Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid lg:grid-cols-4 gap-4">
          <Card className="lg:col-span-3">
            <CardHeader>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <CardTitle className="flex items-center gap-2"><Wallet className="h-5 w-5" /> Sessão aberta</CardTitle>
                <div className="flex items-center gap-2">
                  <Badge>Aberta desde {format(new Date(caixa.aberto_em), "dd/MM HH:mm", { locale: ptBR })}</Badge>
                  <Button size="sm" variant="outline" onClick={imprimirResumo}>
                    <Printer className="h-4 w-4 mr-2" /> Imprimir
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2 text-sm">
                <Stat label="Abertura" value={fmt(Number(caixa.valor_abertura))} />
                <Stat label="Vendas" value={fmt(resumo.vendas)} accent="text-emerald-600" />
                <Stat label="Taxa de Serviço" value={fmt(resumo.taxaServico)} accent="text-indigo-600" />
                <Stat label="Taxa de Entrega" value={fmt(resumo.taxaEntrega)} accent="text-cyan-600" />
                <Stat label="Vendas Fiado" value={fmt(resumo.vendasFiado)} accent="text-amber-600" />
                <Stat label="Faturamento Total" value={fmt(resumo.faturamentoTotal)} accent="text-blue-600" />
                <Stat label="Suprimentos/Entradas" value={fmt(resumo.entradas)} />
                <Stat label="Sangrias/Saídas" value={fmt(resumo.saidas)} accent="text-rose-600" />
              </div>
              <Separator className="my-4" />
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Saldo esperado em caixa</span>
                <span className="text-2xl font-bold">{fmt(resumo.esperado)}</span>
              </div>

              <Separator className="my-4" />
              <h4 className="font-semibold mb-2">Últimos movimentos</h4>
              <div className="max-h-64 overflow-auto space-y-1 text-sm">
                {(() => {
                  const items: Array<{ key: string; when: string; tipo: string; descricao: string; valor: number; sign: "+" | "-"; vendaId?: string; movimentoId?: string; accent: string; }> = [];
                  // Todas as vendas finalizadas da sessão (PDV, Comandas, Entregas, qualquer forma de pagamento)
                  for (const v of vendasSessao as any[]) {
                    const total = Number(v.total || 0) + Number(v.taxa_servico || 0);
                    const tipoLabel = (v.tipo || "venda").toString();
                    const fp = (v.forma_pagamento || "—").toString();
                    const cliente = v.clientes?.nome ? ` — ${v.clientes.nome}` : "";
                    items.push({
                      key: `v-${v.id}`,
                      when: v.finalizada_em || v.created_at,
                      tipo: tipoLabel,
                      descricao: `Venda #${v.numero} • ${fp}${cliente}`,
                      valor: total,
                      sign: "+",
                      vendaId: v.id,
                      accent: fp === "fiado" ? "text-amber-600" : "text-emerald-600",
                    });
                  }
                  // Movimentos que não são vendas (sangria, suprimento, entrada de fiado etc.)
                  for (const m of movimentos as any[]) {
                    if (m.tipo === "venda") continue;
                    const isOut = m.tipo === "saida" || m.tipo === "sangria";
                    items.push({
                      key: `m-${m.id}`,
                      movimentoId: m.id,
                      when: m.created_at,
                      tipo: m.tipo,
                      descricao: m.descricao ?? "—",
                      valor: Number(m.valor),
                      sign: isOut ? "-" : "+",
                      accent: isOut ? "text-rose-600" : "text-emerald-600",
                    });
                  }
                  items.sort((a, b) => (b.when || "").localeCompare(a.when || ""));
                  if (items.length === 0) return <p className="text-muted-foreground">Nenhum movimento ainda.</p>;
                  return items.map((it) => {
                    const clickable = !!it.vendaId;
                    return (
                      <div
                        key={it.key}
                        onClick={clickable ? () => { if (it.vendaId) setReciboVendaId(it.vendaId); } : undefined}
                        className={`flex items-center justify-between gap-2 py-1 border-b last:border-b-0 ${clickable ? "cursor-pointer hover:bg-muted/50 rounded px-1" : ""}`}
                        title={clickable ? "Abrir venda para consulta / reimpressão" : undefined}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Badge variant="outline" className="capitalize">{it.tipo}</Badge>
                          <span className={clickable ? "text-primary underline-offset-2 hover:underline" : "text-muted-foreground"}>{it.descricao}</span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className={`${it.accent} whitespace-nowrap`}>{it.sign}{fmt(it.valor)}</span>
                          {(["editar", "excluir"] as const).map((action) => <Tooltip key={action}><TooltipTrigger asChild><Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`${action === "editar" ? "Editar" : "Excluir"} ${it.descricao}`} onClick={(e) => { e.stopPropagation(); const id = it.vendaId ?? it.movimentoId; if (id) setCorrectionTarget({ id, kind: it.vendaId ? "venda" : "movimento", action }); }}>{action === "editar" ? <Pencil className="h-4 w-4" /> : <Trash2 className="h-4 w-4 text-destructive" />}</Button></TooltipTrigger><TooltipContent>{action === "editar" ? "Editar" : "Excluir"}</TooltipContent></Tooltip>)}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">
            <Card>
              <CardHeader><CardTitle className="text-base flex items-center gap-2">
                {movTipo === "sangria" ? <ArrowUpCircle className="h-4 w-4" /> : <ArrowDownCircle className="h-4 w-4" />}
                Sangria / Suprimento
              </CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div className="flex gap-2">
                  <Button size="sm" variant={movTipo === "sangria" ? "default" : "outline"} onClick={() => setMovTipo("sangria")} className="flex-1">Sangria</Button>
                  <Button size="sm" variant={movTipo === "suprimento" ? "default" : "outline"} onClick={() => setMovTipo("suprimento")} className="flex-1">Suprimento</Button>
                </div>
                <CurrencyInput value={movValor} onChange={(n) => setMovValor(String(n))} />
                <Input placeholder="Descrição" value={movDesc} onChange={(e) => setMovDesc(e.target.value)} />
                <Button onClick={registrarMov} disabled={loading || !movValor} className="w-full">Registrar</Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base flex items-center gap-2"><DoorClosed className="h-4 w-4" /> Fechar caixa</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <Label className="text-xs">Valor contado em caixa</Label>
                  <CurrencyInput value={fechValor} onChange={(n) => setFechValor(String(n))} placeholder={fmt(resumo.esperado)} />
                </div>
                <Textarea placeholder="Observações" value={fechObs} onChange={(e) => setFechObs(e.target.value)} />
                <p className="text-xs text-muted-foreground">Se deixar em branco, será considerado o saldo esperado ({fmt(resumo.esperado)}).</p>
                <Button variant="destructive" onClick={() => {
                  if ((comandasAbertas as any[]).length > 0) setMostrarPendentes(true);
                  else if ((entregasPendentes as any[]).length > 0) setMostrarEntregasPendentes(true);
                  else setMostrarTotalizacao(true);
                }} disabled={loading} className="w-full">Fechar caixa</Button>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <FechamentoCaixaDialog
        sessaoId={relatorioSessaoId}
        open={!!relatorioSessaoId}
        onClose={() => {
          setRelatorioSessaoId(null);
          navigate({ to: "/" });
        }}
      />

      <ReciboDialog vendaId={reciboVendaId} onClose={() => setReciboVendaId(null)} />
      {correctionTarget && <CashCorrectionDialog key={`${correctionTarget.id}-${correctionTarget.action}`} target={correctionTarget} onClose={() => setCorrectionTarget(null)} />}

      <TotalizacaoVendasDialog
        open={mostrarTotalizacao}
        onClose={() => setMostrarTotalizacao(false)}
        onConfirm={fecharCaixa}
        vendasSessao={vendasSessao as any[]}
      />

      <ComandasPendentesDialog
        open={mostrarPendentes}
        onClose={() => setMostrarPendentes(false)}
        comandas={comandasAbertas as any[]}
        onSelect={(id) => {
          setMostrarPendentes(false);
          setComandaEditandoId(id);
        }}
      />

      <EntregasPendentesDialog
        open={mostrarEntregasPendentes}
        onClose={() => setMostrarEntregasPendentes(false)}
        entregas={entregasPendentes as any[]}
        onSelect={(vendaId) => {
          setMostrarEntregasPendentes(false);
          setComandaEditandoId(vendaId);
        }}
      />


      <VendaEditor
        vendaId={comandaEditandoId}
        open={!!comandaEditandoId}
        onClose={() => {
          setComandaEditandoId(null);
          qc.invalidateQueries({ queryKey: ["comandas_abertas_caixa_check"] });
          qc.invalidateQueries({ queryKey: ["entregas_pendentes_caixa_check"] });
          qc.invalidateQueries({ queryKey: ["caixa_vendas_sessao"] });
          qc.invalidateQueries({ queryKey: ["caixa_movimentos"] });
        }}
        onFinalized={() => {
          qc.invalidateQueries({ queryKey: ["comandas_abertas_caixa_check"] });
          qc.invalidateQueries({ queryKey: ["entregas_pendentes_caixa_check"] });
        }}
      />
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-lg font-semibold ${accent ?? ""}`}>{value}</p>
    </div>
  );
}
