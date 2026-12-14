import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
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
import { useAuth } from "@/hooks/useAuth";
import { nomeDoOperador } from "@/lib/operador-caixa";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { DoorOpen, DoorClosed, ArrowDownCircle, ArrowUpCircle, Wallet, Printer, Pencil, Trash2 } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { format } from "date-fns";
import { useEmpresa } from "@/hooks/useEmpresa";
import { printThermal } from "@/lib/thermalPrint";
import { buildCaixaReportLines } from "@/lib/caixaReport";
import { buscarCaixaResumo, buscarNaRuaAnteriores, cartaoVendasDinheiro, totaisPorForma } from "@/lib/caixa-resumo";
import { abrirCaixa as abrirCaixaRpc, fecharCaixa as fecharCaixaRpc, movimentarCaixa } from "@/lib/caixa-rpc";
import { AutorizacaoGerenteDialog } from "@/components/AutorizacaoGerenteDialog";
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
  // Gerente, admin ou Master já é o responsável: o banco o deixa fechar com dinheiro na rua sem código.
  const { isAdminOrManager } = useAuth();
  const { data: empresa } = useEmpresa();
  const [abrirValor, setAbrirValor] = useState("0");
  const [abrirObs, setAbrirObs] = useState("");
  // Valor contado: obrigatório (null = ainda não informado).
  const [fechValor, setFechValor] = useState<number | null>(null);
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
  const [pedirAutorizacao, setPedirAutorizacao] = useState(false);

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

  // Só para a lista "Últimos movimentos": os números do caixa vêm do resumo do banco.
  const { data: vendasSessao = [] } = useQuery({
    queryKey: ["caixa_vendas_sessao", caixa?.id],
    enabled: !!caixa?.id,
    queryFn: async () => {
      if (!caixa) return [];
      const { data } = await supabase
        .from("vendas")
        .select("id, numero, total, forma_pagamento, status, tipo, finalizada_em, created_at, cliente_id, clientes(nome)")
        .eq("sessao_caixa_id", caixa.id)
        .eq("status", "finalizada");
      return data ?? [];
    },
  });

  // O resumo do caixa calculado no banco (caixa_resumo): tela, impresso e fechamento usam o mesmo.
  // O tempo real (useRealtimeSync) invalida esta consulta a cada mudança nas tabelas do caixa.
  const { data: resumo, error: erroResumo } = useQuery({
    queryKey: ["caixa_resumo", caixa?.id],
    enabled: !!caixa?.id,
    queryFn: () => buscarCaixaResumo(caixa!.id),
  });

  // Dinheiro de entrega que ficou na rua de caixas já fechados (emergência): só informação.
  const { data: naRuaAnteriores } = useQuery({
    queryKey: ["caixa_na_rua_anteriores", depositoId],
    enabled: !!caixa?.id && !!depositoId,
    queryFn: buscarNaRuaAnteriores,
  });

  const { data: abertoPor } = useQuery({
    queryKey: ["profile_nome", caixa?.aberto_por],
    enabled: !!caixa?.aberto_por,
    // Perfil visível, senão equipe_resumo, senão "Master" ou "Ex-funcionário".
    queryFn: () => (caixa ? nomeDoOperador(caixa.aberto_por) : null),
  });

  const naRua = resumo?.na_rua.total ?? 0;
  const comandasAbertas = resumo?.comandas_abertas ?? [];
  // Vendas reabertas (Voltar ou correção "reabrir") pendentes: de qualquer tipo, mesmo vazias.
  const vendasReabertas = resumo?.vendas_reabertas ?? [];
  const totalVendas = resumo ? totaisPorForma(resumo).total : 0;

  function atualizarCaixa() {
    qc.invalidateQueries({ queryKey: ["caixa_resumo"] });
    qc.invalidateQueries({ queryKey: ["caixa_movimentos"] });
    qc.invalidateQueries({ queryKey: ["caixa_vendas_sessao"] });
    qc.invalidateQueries({ queryKey: ["caixa_na_rua_anteriores"] });
  }

  async function abrirCaixa() {
    setLoading(true);
    try {
      await abrirCaixaRpc({ valorAbertura: Number(abrirValor) || 0, observacoes: abrirObs, depositoId });
      toast.success("Caixa aberto");
      setAbrirObs(""); setAbrirValor("0");
      qc.invalidateQueries({ queryKey: ["caixa_aberto"] });
      atualizarCaixa();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível abrir o caixa.");
    } finally {
      setLoading(false);
    }
  }

  async function fecharCaixa(autorizacao?: string) {
    if (!caixa || fechValor == null) return;
    const sessaoId = caixa.id;
    setLoading(true);
    try {
      await fecharCaixaRpc({ sessaoId, valorContado: fechValor, observacoes: fechObs, autorizacao });
      toast.success("Caixa fechado");
      setFechValor(null); setFechObs("");
      qc.invalidateQueries({ queryKey: ["caixa_aberto"] });
      atualizarCaixa();
      setRelatorioSessaoId(sessaoId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível fechar o caixa.");
      atualizarCaixa();
    } finally {
      setLoading(false);
    }
  }

  /** Comandas abertas e vendas reabertas bloqueiam; dinheiro na rua pede o gerente; depois a totalização. */
  function iniciarFechamento() {
    if (comandasAbertas.length > 0 || vendasReabertas.length > 0) setMostrarPendentes(true);
    else if (naRua > 0) setMostrarEntregasPendentes(true);
    else setMostrarTotalizacao(true);
  }

  async function registrarMov() {
    if (!caixa || !movValor || movDesc.trim().length < 3) return;
    setLoading(true);
    try {
      await movimentarCaixa(movTipo, Number(movValor), movDesc.trim());
      toast.success("Movimento registrado");
      setMovValor(""); setMovDesc("");
      atualizarCaixa();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível registrar o movimento.");
    } finally {
      setLoading(false);
    }
  }

  function imprimirResumo() {
    if (!resumo) return;
    printThermal(buildCaixaReportLines(resumo, { empresa: empresa ?? null, abertoPorNome: abertoPor }), "Resumo de Caixa", empresa);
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
                  <Button size="sm" variant="outline" onClick={imprimirResumo} disabled={!resumo}>
                    <Printer className="h-4 w-4 mr-2" /> Imprimir
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {erroResumo && <p className="text-sm text-destructive mb-2">{erroResumo instanceof Error ? erroResumo.message : "Não foi possível carregar o resumo do caixa."}</p>}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2 text-sm">
                <Stat label="Abertura" value={fmt(resumo?.abertura ?? Number(caixa.valor_abertura))} />
                <Stat label="Vendas" value={fmt(totalVendas)} accent="text-emerald-600">
                  {resumo && (
                    <dl className="mt-1 space-y-0.5 text-[11px] leading-tight text-muted-foreground">
                      {POR_FORMA.map(([forma, nome]) => (
                        <div key={forma} className="flex justify-between gap-2">
                          <dt>{nome}</dt>
                          <dd className="whitespace-nowrap tabular-nums">{fmt(resumo.por_forma[forma] ?? 0)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </Stat>
                {(() => {
                  // Líquido em destaque; vendido e estornos de detalhe (os mesmos números do saldo).
                  const cartao = resumo ? cartaoVendasDinheiro(resumo) : null;
                  return (
                    <Stat label="Vendas em dinheiro (líquido)" value={fmt(cartao?.liquido ?? 0)} accent="text-emerald-600">
                      {cartao && cartao.estornos !== 0 && (
                        <dl className="mt-1 space-y-0.5 text-[11px] leading-tight text-muted-foreground">
                          <div className="flex justify-between gap-2"><dt>Vendido</dt><dd className="whitespace-nowrap tabular-nums">{fmt(cartao.vendido)}</dd></div>
                          <div className="flex justify-between gap-2"><dt>Estornos</dt><dd className="whitespace-nowrap tabular-nums">{cartao.estornos > 0 ? "-" + fmt(cartao.estornos) : "+" + fmt(-cartao.estornos)}</dd></div>
                        </dl>
                      )}
                    </Stat>
                  );
                })()}
                <Stat label="Taxa de Serviço" value={fmt(resumo?.taxa_servico ?? 0)} accent="text-indigo-600" />
                <Stat label="Taxa de Entrega" value={fmt(resumo?.taxa_entrega ?? 0)} accent="text-cyan-600" />
                <Stat label="Vendas Fiado" value={fmt(resumo?.por_forma.fiado ?? 0)} accent="text-amber-600" />
                <Stat label="Suprimentos" value={fmt(resumo?.dinheiro.suprimentos ?? 0)} />
                <Stat label="Sangrias" value={fmt(resumo?.dinheiro.sangrias ?? 0)} accent="text-rose-600" />
              </div>
              <Separator className="my-4" />
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Saldo esperado em caixa (só dinheiro)</span>
                <span className="text-2xl font-bold">{resumo ? fmt(resumo.esperado_gaveta) : "—"}</span>
              </div>
              {resumo && (
                <div className="mt-2 space-y-1 text-sm">
                  {resumo.dinheiro.fiado_recebido > 0 && <Linha label="Fiado recebido em dinheiro" value={fmt(resumo.dinheiro.fiado_recebido)} />}
                  {resumo.dinheiro.entregas_caixa_anterior > 0 && <Linha label="dinheiro de entrega de caixa anterior" value={fmt(resumo.dinheiro.entregas_caixa_anterior)} />}
                  {resumo.dinheiro.estornos !== 0 && <Linha label="Estornos em dinheiro" value={"-" + fmt(resumo.dinheiro.estornos)} />}
                  {resumo.estornos.de_outros_caixas !== 0 && <Linha label="estornos de vendas de outros caixas" value={"-" + fmt(resumo.estornos.de_outros_caixas)} />}
                  {naRua > 0 && <Linha label="na rua com o entregador (fora do esperado)" value={fmt(naRua)} accent="text-amber-600" />}
                </div>
              )}
              {(naRuaAnteriores?.total ?? 0) > 0 && (
                <div className="mt-3 rounded-md border border-dashed p-3 text-sm">
                  <div className="flex items-center justify-between font-medium">
                    <span>Na rua de caixas anteriores</span>
                    <span>{fmt(naRuaAnteriores!.total)}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mb-1">Entra neste caixa quando a entrega for marcada como entregue. Não impede o fechamento.</p>
                  {naRuaAnteriores!.entregas.map((e) => (
                    <div key={e.venda_id} className="flex items-center justify-between text-xs">
                      <span>#{e.numero} — {e.entregador ?? "Sem entregador"}</span>
                      <span>{fmt(e.valor)}</span>
                    </div>
                  ))}
                </div>
              )}

              <Separator className="my-4" />
              <h4 className="font-semibold mb-2">Últimos movimentos</h4>
              <div className="max-h-64 overflow-auto space-y-1 text-sm">
                {(() => {
                  const items: Array<{ key: string; when: string; tipo: string; descricao: string; valor: number; sign: "+" | "-"; vendaId?: string; movimentoId?: string; accent: string; naRua?: boolean; }> = [];
                  const naRuaIds = new Set((resumo?.na_rua.entregas ?? []).map((e) => e.venda_id));
                  const vendasListadas = new Set((vendasSessao as any[]).map((v) => v.id));
                  // Todas as vendas finalizadas da sessão (PDV, Comandas, Entregas, qualquer forma de pagamento)
                  for (const v of vendasSessao as any[]) {
                    // vendas.total já inclui a taxa de serviço (0059).
                    const total = Number(v.total || 0);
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
                      naRua: naRuaIds.has(v.id),
                    });
                  }
                  // Movimentos que não são vendas (sangria, suprimento, entrada de fiado etc.)
                  for (const m of movimentos as any[]) {
                    if (m.tipo === "venda") continue;
                    // O dinheiro da entrega desta sessão já aparece na linha "Venda #N".
                    if (m.tipo === "entrega_recebida" && m.venda_id && vendasListadas.has(m.venda_id)) continue;
                    const original = m.estorno_de ? (movimentos as any[]).find((o) => o.id === m.estorno_de) : null;
                    // Venda lançada e cancelada nesta mesma sessão: a venda (cancelada) não é listada,
                    // então o estorno dela também não; a lista fica equilibrada.
                    if (m.tipo === "estorno" && original?.tipo === "venda") continue;
                    const isOut = m.tipo === "saida" || m.tipo === "sangria"
                      || (m.tipo === "estorno" && !(original && (original.tipo === "saida" || original.tipo === "sangria")));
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
                          {it.naRua && <Badge variant="secondary" className="text-amber-600">na rua</Badge>}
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
                <Input placeholder="Motivo (obrigatório)" value={movDesc} onChange={(e) => setMovDesc(e.target.value)} />
                <Button onClick={registrarMov} disabled={loading || !Number(movValor) || movDesc.trim().length < 3} className="w-full">Registrar</Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base flex items-center gap-2"><DoorClosed className="h-4 w-4" /> Fechar caixa</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {comandasAbertas.length > 0 && (
                  <div className="rounded-md border border-amber-500/50 p-2 text-xs space-y-1">
                    <p className="font-medium text-amber-600">Comandas abertas (finalize ou cancele antes de fechar)</p>
                    {comandasAbertas.map((c) => (
                      <button key={c.venda_id} type="button" onClick={() => setComandaEditandoId(c.venda_id)} className="w-full flex justify-between hover:underline">
                        <span>#{c.numero}{c.mesa_numero != null ? ` — Mesa ${c.mesa_numero}` : ""}</span><span>{fmt(c.total)}</span>
                      </button>
                    ))}
                  </div>
                )}
                {vendasReabertas.length > 0 && (
                  <div className="rounded-md border border-amber-500/50 p-2 text-xs space-y-1">
                    <p className="font-medium text-amber-600">Vendas reabertas (finalize ou cancele, com o gerente, antes de fechar)</p>
                    {vendasReabertas.map((c) => (
                      <button key={c.venda_id} type="button" onClick={() => setComandaEditandoId(c.venda_id)} className="w-full flex justify-between hover:underline">
                        <span>Venda reaberta #{c.numero}{c.mesa_numero != null ? ` — Mesa ${c.mesa_numero}` : ""}</span><span>{fmt(c.total)}</span>
                      </button>
                    ))}
                  </div>
                )}
                {naRua > 0 && (
                  <div className="rounded-md border border-amber-500/50 p-2 text-xs space-y-1">
                    <p className="font-medium text-amber-600">na rua com o entregador: {fmt(naRua)}</p>
                    {resumo!.na_rua.entregas.map((e) => (
                      <button key={e.venda_id} type="button" onClick={() => setComandaEditandoId(e.venda_id)} className="w-full flex justify-between hover:underline">
                        <span>#{e.numero} — {e.entregador ?? "Sem entregador"}</span><span>{fmt(e.valor)}</span>
                      </button>
                    ))}
                    <p className="text-muted-foreground">Espere o entregador voltar. Numa emergência, o gerente autoriza o fechamento.</p>
                  </div>
                )}
                <div>
                  <Label className="text-xs" htmlFor="caixa-valor-contado">Valor contado em caixa (obrigatório)</Label>
                  <CurrencyInput id="caixa-valor-contado" value={fechValor ?? ""} onChange={(n) => setFechValor(n)} />
                  {fechValor == null && <p className="text-xs text-muted-foreground mt-1">Conte o dinheiro da gaveta e digite o valor.</p>}
                </div>
                <Textarea placeholder="Observações" value={fechObs} onChange={(e) => setFechObs(e.target.value)} />
                <Button variant="destructive" onClick={iniciarFechamento} disabled={loading || fechValor == null || !resumo} className="w-full">
                  {naRua > 0 && !isAdminOrManager ? "Fechar com autorização do gerente" : "Fechar caixa"}
                </Button>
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
        onConfirm={() => { if (naRua > 0 && !isAdminOrManager) setPedirAutorizacao(true); else void fecharCaixa(); }}
        resumo={resumo}
      />

      {pedirAutorizacao && caixa && (
        <AutorizacaoGerenteDialog
          alvo={{ kind: "sessao", id: caixa.id, action: "fechar" }}
          motivos={["fechamento_entrega_na_rua"]}
          onAutorizado={(token) => { setPedirAutorizacao(false); void fecharCaixa(token); }}
          onClose={() => setPedirAutorizacao(false)}
        />
      )}

      <ComandasPendentesDialog
        open={mostrarPendentes}
        onClose={() => setMostrarPendentes(false)}
        comandas={comandasAbertas.map((c) => ({ id: c.venda_id, numero: c.numero, mesa_numero: c.mesa_numero, total: c.total }))}
        reabertas={vendasReabertas.map((c) => ({ id: c.venda_id, numero: c.numero, mesa_numero: c.mesa_numero, total: c.total }))}
        onSelect={(id) => {
          setMostrarPendentes(false);
          setComandaEditandoId(id);
        }}
      />

      <EntregasPendentesDialog
        open={mostrarEntregasPendentes}
        onClose={() => setMostrarEntregasPendentes(false)}
        entregas={resumo?.na_rua.entregas ?? []}
        total={naRua}
        onSelect={(vendaId) => {
          setMostrarEntregasPendentes(false);
          setComandaEditandoId(vendaId);
        }}
        onFecharComAutorizacao={() => {
          setMostrarEntregasPendentes(false);
          setMostrarTotalizacao(true);
        }}
      />


      <VendaEditor
        vendaId={comandaEditandoId}
        open={!!comandaEditandoId}
        onClose={() => {
          setComandaEditandoId(null);
          atualizarCaixa();
        }}
        onFinalized={atualizarCaixa}
      />
    </div>
  );
}

function Linha({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className={`flex items-center justify-between ${accent ?? "text-muted-foreground"}`}>
      <span>{label}</span><span className="font-medium">{value}</span>
    </div>
  );
}

/** Vendas por forma, na ordem do impresso (resumo.por_forma). */
const POR_FORMA = [
  ["dinheiro", "Dinheiro"],
  ["pix", "PIX"],
  ["debito", "Débito"],
  ["credito", "Crédito"],
  ["fiado", "Fiado"],
] as const;

/** Cartão do resumo: rótulo em até duas linhas no topo e valor sem quebra, alinhado entre cartões. */
function Stat({ label, value, accent, children }: { label: string; value: string; accent?: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border p-3 min-w-0">
      <p className="text-xs leading-tight text-muted-foreground line-clamp-2 min-h-[2.5em]" title={label}>{label}</p>
      <p className={`mt-1 text-lg font-semibold whitespace-nowrap tabular-nums ${accent ?? ""}`}>{value}</p>
      {children}
    </div>
  );
}
