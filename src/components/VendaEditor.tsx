import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Receipt, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ReciboDialog } from "@/components/ReciboDialog";
import { CurrencyInput } from "@/components/CurrencyInput";
import { Checkbox } from "@/components/ui/checkbox";
import { ClienteCombobox } from "@/components/ClienteCombobox";
import { useServerFn } from "@tanstack/react-start";
import { emitirNfce } from "@/lib/nfce.functions";
import { useEmpresa } from "@/hooks/useEmpresa";
import { fiadoAutorizado } from "@/lib/fiado.shared";
import { avaliarTaxaDoEndereco } from "@/lib/taxa-entrega-endereco";
import type { Endereco } from "@/lib/distancia-entrega";

interface Props {
  vendaId: string | null;
  open: boolean;
  onClose: () => void;
  onFinalized?: () => void;
  onVendaCreated?: (vendaId: string) => Promise<void> | void;
  onVendaFinalizada?: (vendaId: string) => Promise<void> | void;
  draft?: {
    tipo: "balcao" | "mesa" | "entrega";
    sessaoCaixaId: string;
    mesaNumero?: number | null;
    clienteId?: string | null;
    taxaEntrega?: number;
    taxaConfirmada?: boolean;
    enderecoEntrega?: Endereco;
    autoCreate?: boolean;
  };
}


const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function VendaEditor({ vendaId, open, onClose, onFinalized, onVendaCreated, onVendaFinalizada, draft }: Props) {
  const qc = useQueryClient();
  const creatingVendaRef = useRef<Promise<string | null> | null>(null);
  const createdVendaIdRef = useRef<string | null>(null);
  const [createdVendaId, setCreatedVendaId] = useState<string | null>(null);
  const currentVendaId = vendaId ?? createdVendaId;
  const [busca, setBusca] = useState("");
  const [desconto, setDesconto] = useState<number>(0);
  const [taxaEntrega, setTaxaEntrega] = useState<number>(0);
  const [finalizando, setFinalizando] = useState(false);
  const [formaPagto, setFormaPagto] = useState("dinheiro");
  const [valorRecebido, setValorRecebido] = useState<number>(0);
  const [reciboId, setReciboId] = useState<string | null>(null);
  const [wasFinalized, setWasFinalized] = useState(false);
  const [draftClienteId, setDraftClienteId] = useState<string | null>(draft?.clienteId ?? null);
  const [taxaServico, setTaxaServico] = useState(false);
  const [emitindo, setEmitindo] = useState(false);
  const [confirmarNfce, setConfirmarNfce] = useState(false);
  const emitirNfceFn = useServerFn(emitirNfce);
  const { data: empresaCfg } = useEmpresa();
  const nfceOn = !!(empresaCfg as any)?.nfce_habilitado;

  const { data: venda } = useQuery({
    queryKey: ["venda", currentVendaId],
    enabled: !!currentVendaId && open,
    queryFn: async () => {
      const { data } = await supabase
        .from("vendas")
        .select("*, cliente:clientes(nome), itens:venda_itens(*, produto:produtos(descricao, codigo, estoque_atual))")
        .eq("id", currentVendaId!)
        .maybeSingle();
      return data;
    },
  });

  const { data: produtos = [] } = useQuery({
    queryKey: ["produtos_ativos"],
    queryFn: async () => {
      const { data } = await supabase
        .from("produtos")
        .select("id, codigo, descricao, preco_venda, preco_loja, estoque_atual, unidade")
        .eq("ativo", true)
        .order("descricao");
      return data ?? [];
    },
    staleTime: 30_000,
  });

  const { data: clientes = [] } = useQuery({
    queryKey: ["clientes_ativos"],
    queryFn: async () => {
      const { data } = await supabase
        .from("clientes")
        .select("id, nome, pode_comprar_fiado, cep, logradouro, numero, bairro, cidade, uf")
        .eq("ativo", true)
        .order("nome");
      return data ?? [];
    },
    staleTime: 30_000,
  });

  const taxaPorEndereco = open && !vendaId && draft?.tipo === "entrega" && !draft.taxaConfirmada;
  const enderecoTaxa = draftClienteId === (draft?.clienteId ?? null)
    ? draft?.enderecoEntrega
    : clientes.find(c => c.id === draftClienteId);
  const { data: avaliacaoTaxa, isFetching: calculandoTaxa } = useQuery({
    queryKey: ["venda-taxa-endereco", empresaCfg, draftClienteId, enderecoTaxa],
    enabled: taxaPorEndereco && !!empresaCfg && !!enderecoTaxa,
    queryFn: async () => {
      if (!empresaCfg || !enderecoTaxa) return null;
      return avaliarTaxaDoEndereco(empresaCfg, enderecoTaxa);
    },
    staleTime: 60_000,
  });
  const taxaPendente = taxaPorEndereco && (calculandoTaxa || avaliacaoTaxa?.status !== "disponivel");
  const taxaAplicada = taxaPorEndereco
    ? (avaliacaoTaxa?.status === "disponivel" ? avaliacaoTaxa.taxa : 0)
    : taxaEntrega;

  async function setCliente(clienteId: string | null) {
    setDraftClienteId(clienteId);
    if (!currentVendaId) return;
    const { error } = await supabase.from("vendas").update({ cliente_id: clienteId } as any).eq("id", currentVendaId);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["venda", currentVendaId] });
    qc.invalidateQueries({ queryKey: ["vendas"] });
  }

  useEffect(() => {
    if (venda) {
      setTaxaEntrega(Number(venda.taxa_entrega ?? 0));
      setDesconto(Number(venda.desconto ?? 0));
      if (Number((venda as any).taxa_servico ?? 0) > 0) setTaxaServico(true);
      if ((venda as any).forma_pagamento) setFormaPagto((venda as any).forma_pagamento);
      if ((venda as any).valor_recebido != null) setValorRecebido(Number((venda as any).valor_recebido));
    }
  }, [venda?.id]);

  async function salvarPagamentoEntrega() {
    if (!currentVendaId) return;
    const patch: any = { forma_pagamento: formaPagto };
    if (formaPagto === "dinheiro") patch.valor_recebido = valorRecebido;
    else patch.valor_recebido = null;
    const { error } = await supabase.from("vendas").update(patch).eq("id", currentVendaId);
    if (error) return toast.error(error.message);
    toast.success("Pagamento atualizado");
    qc.invalidateQueries({ queryKey: ["venda", currentVendaId] });
    qc.invalidateQueries({ queryKey: ["vendas"] });
    qc.invalidateQueries({ queryKey: ["entregas"] });
  }

  useEffect(() => {
    if (open) {
      creatingVendaRef.current = null;
      createdVendaIdRef.current = null;
      setCreatedVendaId(null);
      setDraftClienteId(draft?.clienteId ?? null);
      setWasFinalized(false);
      setValorRecebido(0);
      setTaxaServico(false);
      if (draft && !vendaId) setTaxaEntrega(Number(draft.taxaEntrega ?? 0));
    }
  }, [vendaId, open, draft?.tipo, draft?.sessaoCaixaId, draft?.mesaNumero, draft?.clienteId, draft?.taxaEntrega, draft?.autoCreate]);

  useEffect(() => {
    if (open && !vendaId && draft?.autoCreate && !taxaPendente) void ensureVendaId();
  }, [open, vendaId, draft?.autoCreate, taxaPendente]);


  const filtrados = useMemo(() => {
    const q = busca.toLowerCase();
    if (!q) return produtos.slice(0, 30);
    return produtos.filter((p: any) =>
      p.descricao.toLowerCase().includes(q) || (p.codigo ?? "").includes(q)
    ).slice(0, 30);
  }, [busca, produtos]);

  const itens = (venda as any)?.itens ?? [];
  const subtotal = itens.reduce((s: number, i: any) => s + Number(i.quantidade) * Number(i.preco_unitario), 0);
  const total = subtotal - Number(desconto || 0) + Number(taxaAplicada || 0);
  const vendaStatus = (venda as any)?.status ?? (open && (draft || createdVendaId) ? "aberta" : undefined);
  const vendaTipo = (venda as any)?.tipo ?? draft?.tipo;
  const canEdit = vendaStatus === "aberta";
  const canEditPagamento = canEdit || (vendaStatus === "finalizada" && vendaTipo === "entrega");

  async function ensureVendaId() {
    if (taxaPendente) { toast.error(avaliacaoTaxa?.fora ? "Fora da área de entrega" : "Aguarde o cálculo da taxa ou confira o endereço do cliente."); return null; }
    const activeVendaId = vendaId ?? createdVendaIdRef.current ?? createdVendaId;
    if (activeVendaId) return activeVendaId;
    if (!draft) return null;
    if (creatingVendaRef.current) return creatingVendaRef.current;
    creatingVendaRef.current = (async () => {
      const { data: u } = await supabase.auth.getUser();
      const payload: any = {
        tipo: draft.tipo,
        sessao_caixa_id: draft.sessaoCaixaId,
        vendedor_id: u.user?.id,
        cliente_id: draftClienteId || null,
      };
      if (draft.tipo === "entrega") payload.taxa_entrega = taxaAplicada;
      if (draft.mesaNumero) payload.mesa_numero = draft.mesaNumero;
      const { data, error } = await supabase.from("vendas").insert(payload).select("id").single();
      if (error || !data) {
        toast.error(error?.message ?? "Erro ao iniciar venda");
        return null;
      }
      try {
        await onVendaCreated?.(data.id as string);
      } catch (err: any) {
        await supabase.from("vendas").delete().eq("id", data.id);
        toast.error(err?.message ?? "Erro ao vincular a venda");
        return null;
      }
      createdVendaIdRef.current = data.id as string;
      setCreatedVendaId(data.id);
      qc.invalidateQueries({ queryKey: ["vendas"] });
      return data.id as string;
    })().finally(() => {
      creatingVendaRef.current = null;
    });
    return creatingVendaRef.current;
  }

  async function addItem(produto: any, precoTipo: "deposito" | "loja" = "deposito") {
    const activeVendaId = await ensureVendaId();
    if (!activeVendaId) return;
    const preco = precoTipo === "loja" && Number(produto.preco_loja) > 0
      ? Number(produto.preco_loja)
      : Number(produto.preco_venda);
    const existente = itens.find((i: any) => i.produto_id === produto.id && Number(i.preco_unitario) === preco);
    if (existente) {
      await supabase.from("venda_itens").update({ quantidade: Number(existente.quantidade) + 1 }).eq("id", existente.id);
    } else {
      await supabase.from("venda_itens").insert({
        venda_id: activeVendaId,
        produto_id: produto.id,
        quantidade: 1,
        preco_unitario: preco,
      } as any);
    }
    qc.invalidateQueries({ queryKey: ["venda", activeVendaId] });
  }

  async function updQtd(itemId: string, qtd: number) {
    if (qtd <= 0) {
      await supabase.from("venda_itens").delete().eq("id", itemId);
    } else {
      await supabase.from("venda_itens").update({ quantidade: qtd }).eq("id", itemId);
    }
    qc.invalidateQueries({ queryKey: ["venda", currentVendaId] });
  }

  async function finalizar() {
    if (finalizando) return;
    if (taxaPendente) return toast.error(avaliacaoTaxa?.fora ? "Fora da área de entrega" : "Confira o endereço para calcular a taxa de entrega.");
    if (!currentVendaId) return toast.error("Adicione itens à venda");
    if (itens.length === 0) return toast.error("Adicione itens à venda");
    if (total <= 0) return toast.error("Venda com valor R$ 0,00 não pode ser finalizada");
    setFinalizando(true);
    const { error } = await supabase.rpc("finalizar_venda", {
      _venda_id: currentVendaId,
      _forma_pagamento: formaPagto,
      _desconto: Number(desconto || 0),
      _taxa_entrega: Number(taxaAplicada || 0),
    });
    if (error) { setFinalizando(false); return toast.error(error.message); }
    const patch: any = {};
    if (formaPagto === "dinheiro" && valorRecebido > 0) patch.valor_recebido = valorRecebido;
    if (vendaTipo === "mesa" && taxaServico) patch.taxa_servico = Number((total * 0.1).toFixed(2));
    if (Object.keys(patch).length) {
      await supabase.from("vendas").update(patch).eq("id", currentVendaId);
    }
    if (patch.taxa_servico) {
      await supabase
        .from("caixa_movimentos")
        .update({ valor: Number((total + patch.taxa_servico).toFixed(2)) })
        .eq("venda_id", currentVendaId)
        .eq("tipo", "venda");
    }
    toast.success("Venda finalizada");
    Promise.resolve(onVendaFinalizada?.(currentVendaId)).catch(() => {});
    setFinalizando(false);
    setWasFinalized(true);
    setReciboId(currentVendaId);
    qc.invalidateQueries({ queryKey: ["vendas"] });
    qc.invalidateQueries({ queryKey: ["produtos_ativos"] });
    qc.invalidateQueries({ queryKey: ["caixa_movimentos"] });
  }

  async function cancelar() {
    if (!currentVendaId) return onClose();
    if (!confirm("Cancelar esta venda?")) return;
    const { error } = await supabase.rpc("cancelar_venda", { _venda_id: currentVendaId });
    if (error) return toast.error(error.message);
    toast.success("Venda cancelada");
    qc.invalidateQueries({ queryKey: ["vendas"] });
    onClose();
  }

  async function emitirNota() {
    if (!currentVendaId) return;
    setEmitindo(true);
    try {
      const r = await emitirNfceFn({ data: { vendaId: currentVendaId } });
      if (r.ok) {
        toast.success(r.mensagem);
        const url = (r as any).nota?.url_danfe;
        if (url) window.open(url, "_blank");
      } else toast.error(r.mensagem);
      qc.invalidateQueries({ queryKey: ["nfce_notas"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Erro ao emitir NFC-e");
    } finally {
      setEmitindo(false);
    }
  }

  async function handleClose() {
    const finalized = wasFinalized;
    // Não registra vendas vazias (R$ 0,00): se nada foi adicionado, remove o rascunho.
    if (!finalized && currentVendaId && (venda as any)?.status === "aberta" && itens.length === 0) {
      await supabase.from("vendas").delete().eq("id", currentVendaId);
      qc.invalidateQueries({ queryKey: ["vendas"] });
    }
    createdVendaIdRef.current = null;
    setCreatedVendaId(null);
    onClose();
    if (finalized) onFinalized?.();
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
        <DialogContent className="max-w-4xl max-h-[92vh] p-3 overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between pr-6">
              <span>
                Venda #{(venda as any)?.numero ?? "—"}{" "}
                <Badge variant="outline" className="ml-2 capitalize">{vendaTipo}</Badge>
                {((venda as any)?.mesa_numero || draft?.mesaNumero) && <Badge className="ml-2">Mesa {(venda as any)?.mesa_numero ?? draft?.mesaNumero}</Badge>}
              </span>
              <Badge variant={vendaStatus === "finalizada" ? "default" : "secondary"} className="capitalize">
                {vendaStatus}
              </Badge>
            </DialogTitle>
            <DialogDescription asChild>
              <div className="flex items-center gap-2 pt-0">
                <span className="text-sm">Cliente:</span>
                <ClienteCombobox
                  value={((venda as any)?.cliente_id ?? draftClienteId) || null}
                  onChange={(id) => setCliente(id)}
                  options={clientes as any[]}
                  disabled={!canEdit}
                  placeholder="Consumidor não identificado"
                  triggerClassName="w-[260px]"
                />
              </div>
            </DialogDescription>
          </DialogHeader>

          <div className="grid md:grid-cols-2 gap-3 mt-2 flex-1 min-h-0">
            <div>
              <Label>Buscar produto</Label>
              <Input placeholder="Digite código ou descrição..." value={busca} onChange={(e) => setBusca(e.target.value)} />
              <ScrollArea className="h-52 mt-1 border rounded-md">
                <div className="divide-y">
                  {filtrados.map((p: any) => {
                    const temLoja = Number(p.preco_loja) > 0;
                    return (
                      <div key={p.id} className="p-2 flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">{p.descricao}</p>
                          <p className="text-xs text-muted-foreground">{p.codigo} · estoque {Number(p.estoque_atual)} {p.unidade}</p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!canEdit}
                            onClick={() => addItem(p, "deposito")}
                            title="Adicionar com preço de estabelecimento"
                            className="h-8 flex flex-col leading-tight py-1 px-2"
                          >
                            <span className="text-[10px] uppercase text-muted-foreground">Estabelecimento</span>
                            <span className="text-xs font-semibold">{fmt(Number(p.preco_venda))}</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!canEdit || !temLoja}
                            onClick={() => addItem(p, "loja")}
                            title={temLoja ? "Adicionar com preço de loja" : "Preço de loja não cadastrado"}
                            className="h-8 flex flex-col leading-tight py-1 px-2"
                          >
                            <span className="text-[10px] uppercase text-muted-foreground">Loja</span>
                            <span className="text-xs font-semibold">{temLoja ? fmt(Number(p.preco_loja)) : "—"}</span>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </ScrollArea>
            </div>

            <div>
              <Label>Itens da venda</Label>
              <ScrollArea className="h-52 border rounded-md">
                <div className="divide-y">
                  {itens.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nenhum item.</p>}
                  {itens.map((i: any) => (
                    <div key={i.id} className="p-2 flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{i.produto?.descricao}</p>
                        {i.observacoes && <p className="text-xs font-semibold text-primary">{i.observacoes}</p>}
                        <p className="text-xs text-muted-foreground">{fmt(Number(i.preco_unitario))} cada</p>
                      </div>
                      <Input
                        type="text"
                        inputMode="decimal"
                        className="w-20 h-8 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        value={i.quantidade}
                        onFocus={(e) => e.target.select()}
                        onClick={(e) => (e.target as HTMLInputElement).select()}
                        onChange={(e) => {
                          const v = e.target.value.replace(",", ".");
                          if (v === "" || /^\d*\.?\d*$/.test(v)) updQtd(i.id, Number(v || 0));
                        }}
                        disabled={!canEdit}
                      />
                      <span className="text-sm font-semibold w-20 text-right">
                        {fmt(Number(i.quantidade) * Number(i.preco_unitario))}
                      </span>
                      <Button size="icon" variant="ghost" onClick={() => updQtd(i.id, 0)} disabled={!canEdit}>
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </div>
          </div>

          <Separator className="my-2" />

          <div className="grid md:grid-cols-4 gap-3">
            <div>
              <Label>Desconto</Label>
              <CurrencyInput value={desconto} onChange={setDesconto} disabled={!canEdit} />
            </div>
            {vendaTipo === "entrega" && (
              <div>
                <Label>Taxa entrega</Label>
                {taxaPorEndereco ? (
                  <Input aria-label="Taxa entrega" readOnly value={avaliacaoTaxa?.fora ? "Fora da área de entrega" : calculandoTaxa ? "Calculando..." : avaliacaoTaxa?.status === "disponivel" ? fmt(taxaAplicada) : "Confira o endereço do cliente"} />
                ) : (
                  <CurrencyInput value={taxaEntrega} onChange={setTaxaEntrega} disabled={!canEdit} />
                )}
              </div>
            )}
            <div>
              <Label>Forma pagamento</Label>
              <Select value={formaPagto} onValueChange={setFormaPagto} disabled={!canEditPagamento}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="dinheiro">Dinheiro</SelectItem>
                  <SelectItem value="pix">PIX</SelectItem>
                  <SelectItem value="debito">Cartão Débito</SelectItem>
                  <SelectItem value="credito">Cartão Crédito</SelectItem>
                  {(fiadoAutorizado(clientes.find(c => c.id === (venda?.cliente_id ?? draftClienteId))) || formaPagto === "fiado") && <SelectItem value="fiado">Fiado</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end">
              <div className="ml-auto text-right">
                <p className="text-xs text-muted-foreground">Subtotal {fmt(subtotal)}</p>
                <p className="text-2xl font-bold">{fmt(total)}</p>
              </div>
            </div>
          </div>

          {formaPagto === "dinheiro" && (
            <div className="grid md:grid-cols-2 gap-3 mt-2">
              <div>
                <Label>Valor recebido</Label>
                <CurrencyInput value={valorRecebido} onChange={setValorRecebido} disabled={!canEditPagamento} />
              </div>
              <div>
                <Label>Troco</Label>
                <Input readOnly value={fmt(Math.max(0, Number(valorRecebido || 0) - total))} />
              </div>
            </div>
          )}

          {vendaTipo === "mesa" && (
            <div className="flex items-center gap-2 mt-2 p-2 border rounded-md bg-muted/30">
              <Checkbox
                id="taxa-servico"
                checked={taxaServico}
                onCheckedChange={(v) => setTaxaServico(!!v)}
                disabled={!canEdit && vendaStatus !== "finalizada"}
              />
              <Label htmlFor="taxa-servico" className="cursor-pointer flex-1 text-sm">
                Incluir Taxa de serviço - 10%
              </Label>
              {taxaServico && (
                <span className="text-sm font-semibold">
                  + {fmt(total * 0.1)} = {fmt(total * 1.1)}
                </span>
              )}
            </div>
          )}

          <div className="flex gap-2 mt-2 shrink-0">
            <Button variant="outline" onClick={handleClose} className="flex-1"><X className="h-4 w-4 mr-2" />Fechar</Button>
            {canEdit && (
              <>
                <Button variant="destructive" onClick={cancelar}>Cancelar venda</Button>
                <Button onClick={finalizar} disabled={finalizando || taxaPendente} className="flex-1"><Receipt className="h-4 w-4 mr-2" />{finalizando ? "Finalizando..." : "Finalizar e imprimir"}</Button>
              </>
            )}
            {vendaStatus === "finalizada" && (
              <>
                {vendaTipo === "entrega" && (
                  <Button variant="secondary" onClick={salvarPagamentoEntrega}>Salvar pagamento</Button>
                )}
                {nfceOn && (
                  <Button variant="secondary" onClick={() => setConfirmarNfce(true)} disabled={emitindo}>
                    {emitindo ? "Emitindo..." : "Emitir NFC-e"}
                  </Button>
                )}
                <Button onClick={() => setReciboId(currentVendaId)} className="flex-1"><Receipt className="h-4 w-4 mr-2" />Imprimir comprovante</Button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmarNfce} onOpenChange={(o) => !o && setConfirmarNfce(false)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>NFC-e</AlertDialogTitle>
            <AlertDialogDescription>Deseja emitir NFC-e para esta venda?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmarNfce(false)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setConfirmarNfce(false); emitirNota(); }} autoFocus>Sim</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ReciboDialog
        vendaId={reciboId}
        taxaServico={taxaServico}
        recemFinalizada={wasFinalized}
        onVoltar={() => {
          // A venda foi reaberta com autorização: o cupom fecha e a tela da venda continua aberta, agora editável.
          setReciboId(null);
          setWasFinalized(false);
          qc.invalidateQueries({ queryKey: ["venda", currentVendaId] });
          qc.invalidateQueries({ queryKey: ["vendas"] });
          qc.invalidateQueries({ queryKey: ["caixa_movimentos"] });
          qc.invalidateQueries({ queryKey: ["produtos_ativos"] });
        }}
        onClose={() => {
          setReciboId(null);
          if (wasFinalized) {
            creatingVendaRef.current = null;
            createdVendaIdRef.current = null;
            setCreatedVendaId(null);
            setWasFinalized(false);
            setBusca("");
            setDesconto(0);
            setTaxaEntrega(0);
            setValorRecebido(0);
            setTaxaServico(false);
            onClose();
            onFinalized?.();
          }
        }}
      />
    </>
  );
}
