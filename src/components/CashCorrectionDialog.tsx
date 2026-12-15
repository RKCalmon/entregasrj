import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2, ShieldCheck } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { CurrencyInput } from "@/components/CurrencyInput";
import { appMessage } from "@/components/AppMessage";
import { supabase } from "@/integrations/supabase/client";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { authorizeCashCorrection, applyCashCorrection, listCashApprovers } from "@/lib/cash-corrections.functions";
import { correctionTotals, produtosDaCorrecao, saleCorrectionSchema, movementCorrectionSchema, type CorrectionTarget, type SaleCorrection } from "@/lib/cash-correction-rules";
import { PagamentoDividido } from "@/components/PagamentoDividido";
import { buscarPagamentosDaVenda } from "@/lib/venda-rpc";
import { partesParaRpc, type ParteDePagamento } from "@/lib/venda-totais.shared";
import { linhasDasEscolhas, type RetratoEscolhas } from "@/lib/opcoes.shared";

type VendaEmEdicao = Omit<SaleCorrection, "pagamentos">;

export function CashCorrectionDialog({ target, onClose, onApplied }: { target: CorrectionTarget; onClose: () => void; onApplied?: () => void }) {
  const qc = useQueryClient();
  const { depositoId } = useDepositoAtual();
  const listFn = useServerFn(listCashApprovers);
  const authorizeFn = useServerFn(authorizeCashCorrection);
  const applyFn = useServerFn(applyCashCorrection);
  const [step, setStep] = useState<"responsavel" | "senha" | "editar">("responsavel");
  const [responsavelId, setResponsavelId] = useState("");
  const [senha, setSenha] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  // Recusa do banco ao salvar (ex.: fiado ou desconto acima do limite, total menor): fica visível no diálogo.
  const [recusa, setRecusa] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const [registro, setRegistro] = useState<any>(null);
  const [sale, setSale] = useState<VendaEmEdicao>({ itens: [], cliente_id: null, desconto: 0, taxa_entrega: 0, servico: false, observacoes: "" });
  const [partes, setPartes] = useState<ParteDePagamento[]>([]);
  // Retrato das escolhas de cada linha da venda (por item_id), só para mostrar: o banco copia o da linha.
  const [retratos, setRetratos] = useState<Record<string, RetratoEscolhas | null>>({});
  const [movement, setMovement] = useState({ tipo: "entrada", valor: 0, descricao: "" });
  const { data: approvers = [], isPending, isError } = useQuery({ queryKey: ["cash_approvers", depositoId], queryFn: () => listFn() });
  const { data: produtos = [] } = useQuery({ queryKey: ["cash_correction_products", depositoId], enabled: step === "editar" && target.kind === "venda", queryFn: async () => {
    if (!depositoId) return [];
    const { data, error } = await supabase.from("produtos").select("id, descricao, preco_venda, ativo").eq("deposito_id", depositoId).order("descricao");
    if (error) throw error;
    return data ?? [];
  } });
  // Produtos com grupo de opções (Bloco 3): não entram como item simples aqui; mudam pelo "Voltar".
  // TODO(tipos do Lovable): produto_opcao_grupos (0066) entra nos tipos gerados na regeneração.
  const { data: comOpcoes = new Set<string>() } = useQuery({ queryKey: ["cash_correction_products_options", depositoId], enabled: step === "editar" && target.kind === "venda", queryFn: async () => {
    if (!depositoId) return new Set<string>();
    const { data, error } = await (supabase as any).from("produto_opcao_grupos").select("produto_id").eq("deposito_id", depositoId);
    if (error) throw error;
    return new Set<string>(((data ?? []) as { produto_id: string }[]).map((v) => v.produto_id));
  } });
  const produtosNovos = produtosDaCorrecao(produtos, comOpcoes);
  const { data: clientes = [] } = useQuery({ queryKey: ["cash_correction_clients", depositoId], enabled: step === "editar" && target.kind === "venda", queryFn: async () => {
    if (!depositoId) return [];
    const { data, error } = await supabase.from("clientes").select("id, nome").eq("deposito_id", depositoId).order("nome");
    if (error) throw error;
    return data ?? [];
  } });
  async function authorize() {
    setBusy(true);
    try {
      const result = await authorizeFn({ data: { ...target, responsavelId, senha } });
      setSenha(""); setToken(result.token); setRegistro(result.registro);
      const r = result.registro;
      if (target.kind === "venda") {
        setRetratos(Object.fromEntries((r.itens ?? []).map((i: any) => [i.id, (i.escolhas ?? null) as RetratoEscolhas | null])));
        setSale({ itens: (r.itens ?? []).map((i: any) => ({ item_id: i.id, produto_id: i.produto_id, quantidade: Number(i.quantidade), preco_unitario: Number(i.preco_unitario), embalagem_id: i.embalagem_id ?? null, observacao: i.observacoes ?? null })), cliente_id: r.cliente_id, desconto: Number(r.desconto), taxa_entrega: Number(r.taxa_entrega), servico: Number(r.taxa_servico) > 0, observacoes: r.observacoes ?? "" });
        // As partes ativas do pagamento (venda_pagamentos) são o ponto de partida da edição.
        if (target.action === "editar") setPartes((await buscarPagamentosDaVenda(target.id)).map((p) => ({ forma: p.forma, valor: p.valor, recebido: p.valor_recebido })));
      }
      else setMovement({ tipo: r.tipo, valor: Number(r.valor), descricao: r.descricao ?? "" });
      setStep("editar");
    } catch (e) { setSenha(""); appMessage.error(e instanceof Error ? e.message : "Não foi possível autorizar a operação."); }
    finally { setBusy(false); }
  }
  async function save() {
    if (motivo.trim().length < 3) return appMessage.error("Informe o motivo da correção.");
    const parsed = target.action === "excluir" || target.action === "reabrir" ? null : target.kind === "venda" ? saleCorrectionSchema.safeParse({ ...sale, pagamentos: partesParaRpc(partes) }) : movementCorrectionSchema.safeParse(movement);
    if (parsed && !parsed.success) return appMessage.error(parsed.error.issues[0]?.message ?? "Confira os valores informados.");
    setBusy(true);
    setRecusa(null);
    try {
      await applyFn({ data: { token, motivo, dados: parsed?.success ? parsed.data : null } });
      await qc.invalidateQueries();
      if (target.action === "reabrir") onApplied?.(); else onClose();
      appMessage.success(target.action === "reabrir" ? "A venda voltou para a tela de venda para incluir, excluir ou alterar itens. Estoque, caixa e fiado foram atualizados; a autorização ficou registrada." : target.action === "excluir" ? "Registro excluído dos totais. Caixa, estoque e fiado foram atualizados; a autorização ficou registrada." : "Alteração salva. Caixa, estoque, fiado e relatórios foram atualizados.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Não foi possível salvar a correção.";
      setRecusa(msg);
      appMessage.error(msg);
    }
    finally { setBusy(false); }
  }
  const totals = correctionTotals(sale, registro?.tipo);
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="max-w-3xl max-h-[90dvh] overflow-y-auto">
    <DialogHeader><DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5" />{step === "responsavel" ? "Selecionar responsável" : step === "senha" ? "Senha do responsável" : target.action === "excluir" ? "Confirmar exclusão" : target.action === "reabrir" ? "Voltar para a venda" : "Editar registro"}</DialogTitle><DialogDescription>{target.kind === "venda" ? "Venda" : "Movimento de caixa"} · {target.action === "excluir" ? "Exclusão autorizada" : target.action === "reabrir" ? "Reabertura autorizada" : "Edição autorizada"}</DialogDescription></DialogHeader>
    {step === "responsavel" && <div className="space-y-3"><Label>Gestor, diretor ou gerente</Label><Select value={responsavelId} onValueChange={setResponsavelId}><SelectTrigger><SelectValue placeholder="Selecione o responsável" /></SelectTrigger><SelectContent>{approvers.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome} · {r.cargo}</SelectItem>)}</SelectContent></Select>{isPending && <p>Carregando responsáveis...</p>}{isError && <p className="text-destructive">Não foi possível consultar os responsáveis.</p>}{!isPending && !isError && approvers.length === 0 && <p className="text-muted-foreground">Nenhum responsável com acesso cadastrado neste estabelecimento.</p>}</div>}
    {step === "senha" && <form id="cash-approve" onSubmit={(e) => { e.preventDefault(); void authorize(); }} className="space-y-3"><p className="font-semibold">{approvers.find((r) => r.id === responsavelId)?.nome}</p><Label htmlFor="cash-supervisor-password">Senha do responsável</Label><Input id="cash-supervisor-password" type="password" autoComplete="off" value={senha} onChange={(e) => setSenha(e.target.value)} autoFocus disabled={busy} /></form>}
    {step === "editar" && <div className="space-y-4">
      {target.action === "reabrir" ? <p className="text-muted-foreground">A venda <span className="font-semibold">#{registro?.numero}</span> volta para a tela de venda, para incluir, excluir ou alterar itens. Os produtos voltam ao estoque, o valor sai do caixa e o fiado é estornado. A autorização fica registrada.</p> : target.action === "excluir" ? <p className="text-destructive">{target.kind === "venda" ? `Excluir a venda #${registro?.numero} dos totais e devolver seus produtos ao estoque? O histórico de autorização será preservado.` : "Excluir este movimento e atualizar o saldo do caixa e o recebimento de fiado, quando houver?"}</p> : target.kind === "venda" ? <>
        <div><Label>Cliente</Label><Select value={sale.cliente_id ?? "none"} onValueChange={(v) => setSale({ ...sale, cliente_id: v === "none" ? null : v })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Sem cliente</SelectItem>{clientes.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent></Select></div>
        <div className="space-y-3">{sale.itens.map((item, index) => <div key={index} className="grid grid-cols-[1fr_1fr_40px] gap-2 items-end sm:grid-cols-[1fr_80px_100px_36px]"><div className="col-span-full min-w-0 sm:col-span-1"><Label>Produto</Label><Select value={item.produto_id} onValueChange={(id) => setSale({ ...sale, itens: sale.itens.map((i, idx) => idx === index ? (id === i.produto_id ? i : { produto_id: id, quantidade: i.quantidade, preco_unitario: Number(produtos.find((p) => p.id === id)?.preco_venda ?? i.preco_unitario) }) : i) })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{produtosDaCorrecao(produtos, comOpcoes, item.produto_id).map((p) => <SelectItem key={p.id} value={p.id}>{p.descricao}</SelectItem>)}</SelectContent></Select></div><div><Label>Qtd</Label><Input aria-label={`Quantidade item ${index + 1}`} type="number" min="0.001" step="0.001" value={item.quantidade} onChange={(e) => setSale({ ...sale, itens: sale.itens.map((i, idx) => idx === index ? { ...i, quantidade: Number(e.target.value) } : i) })} /></div><div><Label>Unitário</Label><CurrencyInput value={item.preco_unitario} onChange={(v) => setSale({ ...sale, itens: sale.itens.map((i, idx) => idx === index ? { ...i, preco_unitario: v } : i) })} /></div><Button variant="ghost" size="icon" title="Remover item" aria-label={`Remover item ${index + 1}`} onClick={() => setSale({ ...sale, itens: sale.itens.filter((_, idx) => idx !== index) })}><Trash2 className="h-4 w-4" /></Button>{(() => { const linhas = linhasDasEscolhas(item.item_id ? retratos[item.item_id] ?? null : null, item.observacao); return linhas.length > 0 && <ul className="col-span-full -mt-1 pl-3 text-sm text-muted-foreground">{linhas.map((l, n) => <li key={n}>{l}</li>)}</ul>; })()}</div>)}</div>
        <Button variant="outline" size="sm" disabled={!produtosNovos[0]} onClick={() => { const p = produtosNovos[0]; if (p) setSale({ ...sale, itens: [...sale.itens, { produto_id: p.id, quantidade: 1, preco_unitario: Number(p.preco_venda) }] }); }}><Plus className="h-4 w-4 mr-2" />Adicionar item</Button>
        {comOpcoes.size > 0 && <p className="text-sm text-muted-foreground">Produtos com opções não entram aqui. Use Voltar para mudar itens com opções.</p>}
        <div className="grid grid-cols-2 gap-3"><div><Label>Desconto</Label><CurrencyInput value={sale.desconto} onChange={(v) => setSale({ ...sale, desconto: v })} /></div><div><Label>Taxa de entrega</Label><CurrencyInput value={sale.taxa_entrega} onChange={(v) => setSale({ ...sale, taxa_entrega: v })} /></div>{registro?.tipo === "mesa" && <label className="flex items-center gap-2"><Checkbox checked={sale.servico} onCheckedChange={(v) => setSale({ ...sale, servico: v === true })} />Taxa de serviço 10%</label>}</div><p className="font-bold">Total: {totals.total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</p><PagamentoDividido total={totals.total} partes={partes} onChange={setPartes} fiadoPermitido={!!sale.cliente_id} disabled={busy} /><Label>Observações</Label><Textarea value={sale.observacoes} onChange={(e) => setSale({ ...sale, observacoes: e.target.value })} />
      </> : <><Label>Tipo</Label><Select value={movement.tipo} disabled={!!registro?.cliente_lancamento_id} onValueChange={(tipo) => setMovement({ ...movement, tipo })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{[["entrada", "Entrada"], ["saida", "Saída"], ["sangria", "Sangria"], ["suprimento", "Suprimento"]].map(([v, label]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}</SelectContent></Select><Label>Valor</Label><CurrencyInput value={movement.valor} onChange={(valor) => setMovement({ ...movement, valor })} /><Label>Descrição</Label><Textarea value={movement.descricao} onChange={(e) => setMovement({ ...movement, descricao: e.target.value })} /></>}
      <Label htmlFor="cash-correction-reason">Motivo</Label><Textarea id="cash-correction-reason" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      {recusa && <p role="alert" className="rounded-md border border-destructive/50 p-2 text-sm text-destructive">{recusa}</p>}
    </div>}
    <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancelar</Button>{step === "responsavel" ? <Button disabled={!responsavelId || busy} onClick={() => setStep("senha")}>Continuar</Button> : step === "senha" ? <Button type="submit" form="cash-approve" disabled={!senha || busy}>{busy ? "Conferindo..." : "Conferir senha"}</Button> : <Button variant={target.action === "excluir" ? "destructive" : "default"} disabled={busy} onClick={() => void save()}>{busy ? "Salvando..." : target.action === "excluir" ? "Excluir registro" : target.action === "reabrir" ? "Voltar para a venda" : "Salvar alterações"}</Button>}</DialogFooter>
  </DialogContent></Dialog>;
}