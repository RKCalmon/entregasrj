import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ChefHat, MessageSquare, Trash2, Receipt, X } from "lucide-react";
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
import type { Endereco } from "@/lib/distancia-entrega";
import { adicionarItem, atualizarVenda, cancelarVenda, conferirFinalizacao, criarVenda, descartarRascunho, finalizarVenda, mudarObservacao, mudarQuantidade, removerItem, vendaTemLancamentos, type ConferenciaFinalizacao } from "@/lib/venda-rpc";
import { useAuth } from "@/hooks/useAuth";
import { calcularTotaisVenda, ordenarItensDaVenda, parteComTotal, parteInicialDaVenda, type ParteDePagamento } from "@/lib/venda-totais.shared";
import { PagamentoDividido } from "@/components/PagamentoDividido";
import { AutorizacaoGerenteDialog, type ReferenciasAutorizacao } from "@/components/AutorizacaoGerenteDialog";
import { gerenteAprovaSemCodigo, type MotivoAutorizacao, type ValoresAutorizados } from "@/lib/autorizacao.shared";
import { PREFIXO_OTIMISTA, adicionarItemOtimista, avisosEstoqueDaLinha, desfazerItemOtimista, unidadesPorProduto, type ExtraItem, type ItemVenda, type ModoPreco } from "@/lib/venda-otimista";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { estadoDoCatalogo, temEscolhas, useCatalogoOpcoesEquipe } from "@/lib/opcoes-catalogo";
import { linhasDasEscolhas, rotuloPrecoBalcao } from "@/lib/opcoes.shared";
import { EscolhasSheet, OBSERVACAO_MAX, retratoDaPrevia } from "@/components/EscolhasSheet";
import { calcularTaxaEntregaVenda } from "@/lib/taxa-venda.functions";
import { MSG_FORA_DA_AREA } from "@/lib/taxa-mudou.shared";
import { botaoEnviarCozinha, comandaCozinhaLigada, imprimirComandaCozinha, itensParaCozinha } from "@/lib/comanda-cozinha";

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
    /** Texto livre da comanda (0074), quando aberta sem mesa nem cliente. */
    comandaNome?: string | null;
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
  // Muda a cada fechamento: uma criação que termina depois de fechar descarta a própria venda.
  const aberturaRef = useRef(0);
  // Venda criada por este editor desde que abriu (o efeito de abertura limpa createdVendaIdRef).
  const criadaRef = useRef<string | null>(null);
  const createdVendaIdRef = useRef<string | null>(null);
  const [createdVendaId, setCreatedVendaId] = useState<string | null>(null);
  const currentVendaId = vendaId ?? createdVendaId;
  const [busca, setBusca] = useState("");
  const [desconto, setDesconto] = useState<number>(0);
  const [taxaEntrega, setTaxaEntrega] = useState<number>(0);
  const [finalizando, setFinalizando] = useState(false);
  // Partes do pagamento; com uma parte só, o valor acompanha o total.
  const [partes, setPartes] = useState<ParteDePagamento[]>([{ forma: "dinheiro", valor: 0 }]);
  // Fiado acima do limite: aviso antes de seguir. Motivos do gerente: pede o código.
  const [avisoFiado, setAvisoFiado] = useState<ConferenciaFinalizacao | null>(null);
  const continuarFiadoRef = useRef(false);
  const [autorizacao, setAutorizacao] = useState<{ motivos: MotivoAutorizacao[]; valores: ValoresAutorizados; referencias: ReferenciasAutorizacao } | null>(null);
  const [reciboId, setReciboId] = useState<string | null>(null);
  // Cancelar a venda reaberta (já teve pagamento): motivo e, para quem não é gerente, o código.
  const [cancelando, setCancelando] = useState<"motivo" | "autorizacao" | null>(null);
  const [motivoCancelamento, setMotivoCancelamento] = useState("");
  const [gravandoCancelamento, setGravandoCancelamento] = useState(false);
  const { isAdminOrManager } = useAuth();
  const [wasFinalized, setWasFinalized] = useState(false);
  const [draftClienteId, setDraftClienteId] = useState<string | null>(draft?.clienteId ?? null);
  const [taxaServico, setTaxaServico] = useState(false);
  const [emitindo, setEmitindo] = useState(false);
  const [confirmarNfce, setConfirmarNfce] = useState(false);
  const emitirNfceFn = useServerFn(emitirNfce);
  const calcularTaxaFn = useServerFn(calcularTaxaEntregaVenda);
  // Taxa da entrega da equipe: calculada no servidor depois que a entrega é gravada.
  const [taxaEstado, setTaxaEstado] = useState<"ok" | "calculando" | "fora" | "sugerida" | "erro">("ok");
  const taxaPedidaRef = useRef<string | null>(null);
  // Chamadas de item em andamento: a consulta só é recarregada quando a última termina.
  const pendentesRef = useRef(0);
  const { data: empresaCfg } = useEmpresa();
  const { depositoId } = useDepositoAtual();
  // Grupos de opções e embalagens da loja (Bloco 3): produto com algum deles abre a folha de escolhas.
  const catalogoQuery = useCatalogoOpcoesEquipe(depositoId ?? undefined);
  const catalogoOpcoes = catalogoQuery.data;
  // Sem o catálogo pronto (carregando, loja desconhecida ou erro), os botões de produto ficam desligados.
  const estadoOpcoes = estadoDoCatalogo(catalogoQuery, depositoId);
  const opcoesIndisponiveis = estadoOpcoes !== "pronto";
  // O erro do catálogo vira um aviso só (não a cada nova tentativa que falha igual).
  const erroOpcoesAvisado = useRef<string | null>(null);
  useEffect(() => {
    const msg = catalogoQuery.error ? (catalogoQuery.error as Error).message : null;
    if (msg && erroOpcoesAvisado.current !== msg) toast.error(`Não foi possível carregar as opções dos produtos: ${msg}`);
    erroOpcoesAvisado.current = msg;
  }, [catalogoQuery.error]);
  const [folha, setFolha] = useState<{ produto: any; modo: ModoPreco } | null>(null);
  // Observação de um item já lançado (venda_item_observacao).
  const [obsItem, setObsItem] = useState<{ id: string; texto: string } | null>(null);
  const [salvandoObs, setSalvandoObs] = useState(false);
  const nfceOn = !!(empresaCfg as any)?.nfce_habilitado;
  // Comanda da cozinha (Bloco 3): só na loja com empresa_config.comanda_cozinha.
  const { data: comandaLigada = false } = useQuery({
    queryKey: ["comanda_cozinha", depositoId],
    enabled: !!depositoId && open,
    queryFn: () => comandaCozinhaLigada(depositoId!),
    staleTime: 60_000,
  });
  const [imprimindoCozinha, setImprimindoCozinha] = useState(false);
  // A configuração da comanda agora: a do cache, ou lida na hora se a consulta ainda não voltou.
  const comandaAgora = (): Promise<boolean> => depositoId
    ? qc.fetchQuery({ queryKey: ["comanda_cozinha", depositoId], queryFn: () => comandaCozinhaLigada(depositoId), staleTime: 60_000 })
    : Promise.resolve(false);

  const { data: venda } = useQuery({
    queryKey: ["venda", currentVendaId],
    enabled: !!currentVendaId && open,
    queryFn: async () => {
      const { data } = await supabase
        .from("vendas")
        .select("*, cliente:clientes(nome), entrega:entregas(id), itens:venda_itens(*, produto:produtos(descricao, codigo, estoque_atual, categoria:categorias(imprime_cozinha)))")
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

  const taxaPendente = taxaEstado === "calculando" || taxaEstado === "fora" || taxaEstado === "erro";

  /**
   * Taxa da entrega da equipe pela faixa de distância, calculada no servidor sobre o endereço
   * gravado na entrega. O valor devolvido vai para o campo; a equipe ainda pode baixar.
   */
  async function recalcularTaxa(id: string) {
    if (taxaPedidaRef.current === id) return;
    taxaPedidaRef.current = id;
    setTaxaEstado("calculando");
    try {
      const r = await calcularTaxaFn({ data: { vendaId: id } });
      setTaxaEntrega(r.taxa);
      setTaxaEstado(r.calculada ? "ok" : "sugerida");
    } catch (err: any) {
      const fora = err?.message === MSG_FORA_DA_AREA;
      setTaxaEstado(fora ? "fora" : "erro");
      toast.error(fora ? "Fora da área de entrega" : (err?.message ?? "Não foi possível calcular a taxa de entrega."));
    } finally {
      qc.invalidateQueries({ queryKey: ["venda", id] });
    }
  }

  useEffect(() => {
    if (open) { taxaPedidaRef.current = null; setTaxaEstado("ok"); }
  }, [open]);

  // Venda de entrega aberta sem taxa calculada (recém-criada ou com endereço novo): calcula.
  const entregaDaVenda = (venda as any)?.entrega;
  const temEntrega = Array.isArray(entregaDaVenda) ? entregaDaVenda.length > 0 : !!entregaDaVenda;
  const taxaCalculadaEm = (venda as any)?.taxa_calculada_em ?? null;
  useEffect(() => {
    if (!open || !venda || (venda as any).tipo !== "entrega" || (venda as any).status !== "aberta") return;
    if (taxaCalculadaEm) {
      if (taxaPedidaRef.current === venda.id) taxaPedidaRef.current = null;
      return;
    }
    if (temEntrega) void recalcularTaxa(venda.id);
  }, [open, venda?.id, (venda as any)?.status, taxaCalculadaEm, temEntrega]);

  async function setCliente(clienteId: string | null) {
    setDraftClienteId(clienteId);
    if (!currentVendaId) return;
    try {
      await atualizarVenda(currentVendaId, { cliente_id: clienteId });
    } catch (err: any) {
      return toast.error(err?.message ?? "Não foi possível trocar o cliente.");
    }
    qc.invalidateQueries({ queryKey: ["venda", currentVendaId] });
    qc.invalidateQueries({ queryKey: ["vendas"] });
  }

  useEffect(() => {
    if (venda) {
      setTaxaEntrega(Number(venda.taxa_entrega ?? 0));
      setDesconto(Number(venda.desconto ?? 0));
      // Mesa aberta já vem com os 10%; a equipe desmarca se o cliente recusar.
      setTaxaServico((venda as any).tipo === "mesa" && ((venda as any).status === "aberta" || Number((venda as any).taxa_servico ?? 0) > 0));
    }
  }, [venda?.id]);

  useEffect(() => {
    if (open) {
      creatingVendaRef.current = null;
      createdVendaIdRef.current = null;
      setCreatedVendaId(null);
      setDraftClienteId(draft?.clienteId ?? null);
      setWasFinalized(false);
      setPartes([{ forma: "dinheiro", valor: 0 }]);
      setTaxaServico(!vendaId && draft?.tipo === "mesa");
      if (draft && !vendaId) setTaxaEntrega(Number(draft.taxaEntrega ?? 0));
    }
  }, [vendaId, open, draft?.tipo, draft?.sessaoCaixaId, draft?.mesaNumero, draft?.comandaNome, draft?.clienteId, draft?.taxaEntrega, draft?.autoCreate]);

  // Venda aberta com forma já gravada (pedido do app pago no PIX, cartão ou dinheiro com troco):
  // o pagamento começa nela. Roda depois do efeito de abertura acima, que zera para dinheiro.
  const formaGravada = (venda as any)?.status === "aberta" ? (venda as any)?.forma_pagamento ?? null : null;
  useEffect(() => {
    if (open && formaGravada) setPartes((atual) => (atual.length > 1 ? atual : [parteInicialDaVenda(venda as any, total)]));
  }, [open, vendaId, venda?.id, formaGravada]);

  // A entrega nasce junto com a venda (a taxa é calculada no servidor sobre o endereço gravado);
  // fechar sem item descarta o rascunho e a entrega pendente.
  useEffect(() => {
    if (open && !vendaId && (draft?.autoCreate || draft?.tipo === "entrega")) void ensureVendaId();
  }, [open, vendaId, draft?.autoCreate, draft?.tipo]);


  const filtrados = useMemo(() => {
    const q = busca.toLowerCase();
    if (!q) return produtos.slice(0, 30);
    return produtos.filter((p: any) =>
      p.descricao.toLowerCase().includes(q) || (p.codigo ?? "").includes(q)
    ).slice(0, 30);
  }, [busca, produtos]);

  // Na ordem de lançamento, a mesma da comanda da cozinha (ordenarItensDaVenda).
  const itensLidos = (venda as any)?.itens;
  const itens = useMemo(() => ordenarItensDaVenda<any>(itensLidos ?? []), [itensLidos]);
  const subtotal = itens.reduce((s: number, i: any) => s + Number(i.quantidade) * Number(i.preco_unitario), 0);
  // Aviso de estoque em unidades (embalagem × quantidade e produtos ligados às opções), somado por
  // produto na venda inteira, pela mesma conta de venda_baixas_estoque.
  const unidadesDaVenda = useMemo(() => unidadesPorProduto(itens), [itens]);
  const estoqueDosProdutos = useMemo(
    () => new Map(produtos.map((p: any) => [p.id as string, { descricao: p.descricao as string, estoque_atual: Number(p.estoque_atual) }])),
    [produtos]);
  const vendaStatus = (venda as any)?.status ?? (open && (draft || createdVendaId) ? "aberta" : undefined);
  const vendaTipo = ((venda as any)?.tipo ?? draft?.tipo ?? "balcao") as "balcao" | "mesa" | "entrega";
  const canEdit = vendaStatus === "aberta";
  // Linhas da cozinha que ainda faltam enviar (quantidade − cozinha_qtd > 0); as provisórias não contam.
  const pendentesCozinha = itensParaCozinha(itens
    .filter((i: any) => !String(i.id).startsWith(PREFIXO_OTIMISTA))
    .map((i: any) => ({
      id: i.id, quantidade: Number(i.quantidade), cozinha_qtd: Number(i.cozinha_qtd ?? 0),
      categoria_imprime_cozinha: i.produto?.categoria?.imprime_cozinha === true,
      descricao: i.produto?.descricao ?? "", escolhas: null, observacoes: null,
    }))).length;
  const botaoCozinha = botaoEnviarCozinha(vendaStatus, pendentesCozinha);
  // Pré-visualização (a mesma conta do banco); quem confere e grava é finalizar_venda.
  const totais = calcularTotaisVenda({ subtotal, desconto: Number(desconto || 0), taxaEntrega: Number(taxaEntrega || 0), cobrarServico: taxaServico, tipo: vendaTipo });
  const total = totais.total;
  const clienteDaVenda = clientes.find((c) => c.id === ((venda as any)?.cliente_id ?? draftClienteId));
  const fiadoPermitido = fiadoAutorizado(clienteDaVenda);

  // Com uma parte só, ela recebe o total (a forma escolhida recebe o valor restante).
  useEffect(() => {
    setPartes((atual) => (atual.length === 1 && atual[0]!.valor !== total ? [parteComTotal(atual[0]!, total)] : atual));
  }, [total]);

  async function ensureVendaId() {
    const activeVendaId = vendaId ?? createdVendaIdRef.current ?? createdVendaId;
    if (activeVendaId) return activeVendaId;
    if (!draft) return null;
    if (creatingVendaRef.current) return creatingVendaRef.current;
    creatingVendaRef.current = (async () => {
      // O banco põe o caixa aberto, o vendedor e a loja; a taxa calculada nunca vem daqui.
      const abertura = aberturaRef.current;
      let id: string;
      try {
        id = await criarVenda({
          tipo: draft.tipo,
          clienteId: draftClienteId || null,
          mesaNumero: draft.mesaNumero ?? null,
          comandaNome: draft.comandaNome ?? null,
          taxaEntrega: draft.tipo === "entrega" ? Number(draft.taxaEntrega ?? 0) : 0,
        });
      } catch (err: any) {
        toast.error(err?.message ?? "Erro ao iniciar venda");
        return null;
      }
      criadaRef.current = id;
      // Fechou enquanto criava: não liga a entrega e descarta o rascunho.
      if (abertura !== aberturaRef.current) {
        await descartarRascunho(id).catch(() => {});
        criadaRef.current = null;
        return null;
      }
      try {
        await onVendaCreated?.(id);
      } catch (err: any) {
        await descartarRascunho(id).catch(() => {});
        criadaRef.current = null;
        toast.error(err?.message ?? "Erro ao vincular a venda");
        return null;
      }
      // Fechou durante o onVendaCreated: o handleClose (que espera esta criação) descarta.
      if (abertura !== aberturaRef.current) return null;
      createdVendaIdRef.current = id;
      setCreatedVendaId(id);
      qc.invalidateQueries({ queryKey: ["vendas"] });
      return id;
    })().finally(() => {
      creatingVendaRef.current = null;
    });
    return creatingVendaRef.current;
  }

  /** Recarrega a venda só quando a última chamada de item termina (sem piscar no meio). */
  function itemTerminou(id: string) {
    pendentesRef.current = Math.max(0, pendentesRef.current - 1);
    if (pendentesRef.current === 0) qc.invalidateQueries({ queryKey: ["venda", id] });
  }

  function mudarItensNoCache(id: string, mudar: (itens: ItemVenda[]) => ItemVenda[]) {
    qc.setQueryData(["venda", id], (atual: any) => (atual ? { ...atual, itens: mudar(atual.itens ?? []) } : atual));
  }

  // Resposta imediata: o item entra no cache antes da chamada (preço da prévia); o banco decide o
  // preço e o retrato, e a consulta recarregada mostra o que ele gravou.
  async function addItem(produto: any, modo: ModoPreco = "deposito", extra?: ExtraItem) {
    const activeVendaId = await ensureVendaId();
    if (!activeVendaId) return;
    await qc.cancelQueries({ queryKey: ["venda", activeVendaId] });
    mudarItensNoCache(activeVendaId, (lista) => adicionarItemOtimista(lista, produto, modo, extra));
    pendentesRef.current += 1;
    try {
      await adicionarItem(activeVendaId, produto.id, modo, extra && {
        escolhas: extra.escolhas, embalagemId: extra.embalagemId, observacao: extra.observacao, quantidade: extra.quantidade,
      });
    } catch (err: any) {
      // Desfaz só este lançamento: tira a quantidade da linha de mesma chave.
      mudarItensNoCache(activeVendaId, (lista) => desfazerItemOtimista(lista, produto, modo, extra));
      toast.error(err?.message ?? "Não foi possível lançar o item.");
    } finally {
      itemTerminou(activeVendaId);
    }
  }

  // Produto sem grupo e sem embalagem: um clique, como no Bloco 2. Com grupo ou embalagem: a folha.
  function escolherProduto(produto: any, modo: ModoPreco) {
    if (temEscolhas(catalogoOpcoes, produto.id)) setFolha({ produto, modo });
    else void addItem(produto, modo);
  }

  async function salvarObservacao() {
    if (!obsItem || salvandoObs) return;
    const id = currentVendaId;
    setSalvandoObs(true);
    try {
      await mudarObservacao(obsItem.id, obsItem.texto);
      // A cozinha não recebe a observação nova de uma linha já enviada: a tela avisa (Task 9).
      const antes = itens.find((i: any) => i.id === obsItem.id);
      if (comandaLigada && Number(antes?.cozinha_qtd ?? 0) > 0 && (antes?.observacoes ?? "").trim() !== obsItem.texto.trim()) {
        toast.warning("Avise a cozinha");
      }
      setObsItem(null);
    } catch (err: any) {
      toast.error(err?.message ?? "Não foi possível mudar a observação.");
    } finally {
      setSalvandoObs(false);
      // Com item em andamento, o último a terminar recarrega (recarregar agora tiraria as linhas provisórias).
      if (id && pendentesRef.current === 0) qc.invalidateQueries({ queryKey: ["venda", id] });
    }
  }

  async function updQtd(itemId: string, qtd: number) {
    const id = currentVendaId;
    if (!id || itemId.startsWith(PREFIXO_OTIMISTA)) return;
    await qc.cancelQueries({ queryKey: ["venda", id] });
    const anterior = qc.getQueryData(["venda", id]);
    const antes = itens.find((i: any) => i.id === itemId);
    mudarItensNoCache(id, (lista) => qtd <= 0
      ? lista.filter((i) => i.id !== itemId)
      : lista.map((i) => (i.id === itemId ? { ...i, quantidade: qtd } : i)));
    pendentesRef.current += 1;
    try {
      if (qtd <= 0) await removerItem(itemId);
      else await mudarQuantidade(itemId, qtd);
      // Diminuir ou tirar uma linha já enviada: não há comanda de cancelamento, a tela avisa.
      if (comandaLigada && Number(antes?.cozinha_qtd ?? 0) > 0 && qtd < Number(antes?.quantidade ?? 0)) {
        toast.warning("Avise a cozinha");
      }
    } catch (err: any) {
      if (pendentesRef.current === 1) qc.setQueryData(["venda", id], anterior);
      toast.error(err?.message ?? "Não foi possível mudar o item.");
    } finally {
      itemTerminou(id);
    }
  }

  function dadosFinalizacao() {
    return { pagamentos: partes, desconto: Number(desconto || 0), taxaEntrega: vendaTipo === "entrega" ? Number(taxaEntrega || 0) : 0, cobrarServico: vendaTipo === "mesa" && taxaServico };
  }

  /** 1) confere no banco; 2) aviso de fiado acima do limite; 3) código do gerente; 4) finaliza. */
  async function finalizar() {
    if (finalizando) return;
    if (taxaPendente) return toast.error(taxaEstado === "fora" ? "Fora da área de entrega"
      : taxaEstado === "erro" ? "Não foi possível calcular a taxa de entrega. Tente de novo." : "Aguarde o cálculo da taxa de entrega.");
    if (!currentVendaId) return toast.error("Adicione itens à venda");
    if (itens.length === 0) return toast.error("Adicione itens à venda");
    if (total <= 0) return toast.error("Venda com valor R$ 0,00 não pode ser finalizada");
    if (partes.some((p) => p.forma === "fiado") && !fiadoPermitido) return toast.error("Fiado exige cliente autorizado.");
    setFinalizando(true);
    let c: ConferenciaFinalizacao;
    try {
      c = await conferirFinalizacao(currentVendaId, dadosFinalizacao());
    } catch (err: any) {
      setFinalizando(false);
      return toast.error(err?.message ?? "Não foi possível conferir a venda.");
    }
    const falta = Math.round(Number(c.falta) * 100) / 100;
    if (falta !== 0) {
      setFinalizando(false);
      return toast.error(falta > 0 ? `Falta ${fmt(falta)} no pagamento.` : `Os pagamentos passam do total em ${fmt(-falta)}.`);
    }
    if (c.fiado && Number(c.fiado.limite) > 0 && Number(c.fiado.depois) > Number(c.fiado.limite)) {
      continuarFiadoRef.current = false;
      setAvisoFiado(c);
      return;
    }
    seguirFinalizacao(c);
  }

  function seguirFinalizacao(c: ConferenciaFinalizacao) {
    // O gerente (ou diretor, ou Master) aprova a própria venda: o banco não pede o código dele.
    // Só o fiado acima do limite e o total menor da venda reaberta voltam como motivo para ele.
    const gerenteAprova = gerenteAprovaSemCodigo(c.motivos, isAdminOrManager);
    if (c.motivos.length > 0 && !gerenteAprova) {
      const calculada = (venda as any)?.taxa_entrega_calculada;
      setAutorizacao({
        motivos: c.motivos,
        // O código vale só até estes valores: desconto, taxa de entrega e o saldo devedor do fiado.
        valores: {
          desconto: Number(c.desconto),
          ...(vendaTipo === "entrega" ? { taxa_entrega: Number(c.taxa_entrega) } : {}),
          ...(c.motivos.includes("fiado_acima_limite") && c.fiado ? { fiado: Number(c.fiado.depois) } : {}),
          // Venda reaberta com total menor: o código vale só para este total (ou maior).
          ...(c.motivos.includes("total_menor_que_original") ? { total_minimo: Number(c.total) } : {}),
        },
        referencias: {
          limiteDesconto: Number(c.limite_desconto),
          taxaCalculada: calculada == null ? null : Number(calculada),
          fiado: c.fiado ? { saldo: Number(c.fiado.saldo), limite: Number(c.fiado.limite), depois: Number(c.fiado.depois) } : null,
          totalOriginal: c.total_original == null ? null : Number(c.total_original),
        },
      });
      return;
    }
    void gravarFinalizacao(null);
  }

  async function gravarFinalizacao(token: string | null) {
    if (!currentVendaId) { setFinalizando(false); return; }
    const id = currentVendaId;
    try {
      await finalizarVenda(id, { ...dadosFinalizacao(), autorizacao: token });
    } catch (err: any) {
      setFinalizando(false);
      return toast.error(err?.message ?? "Não foi possível finalizar a venda.");
    }
    toast.success("Venda finalizada");
    // Balcão e entrega: a comanda sai sozinha com o que falta (a mesa só pelo botão). A configuração
    // é lida na hora se a consulta ainda está carregando: nunca pula a impressão por estar carregando.
    const mesaComPendentes = vendaTipo === "mesa" && pendentesCozinha > 0;
    void comandaAgora().then((ligada) => {
      if (!ligada) return;
      if (vendaTipo === "balcao" || vendaTipo === "entrega") void enviarCozinha(id, false, true);
      else if (mesaComPendentes) {
        toast.warning("Esta mesa tem itens que não foram para a cozinha. Se precisar, use \"Enviar para a cozinha\".");
      }
    }).catch(() => {});
    Promise.resolve(onVendaFinalizada?.(id)).catch(() => {});
    setFinalizando(false);
    setWasFinalized(true);
    setReciboId(id);
    qc.invalidateQueries({ queryKey: ["venda", id] });
    qc.invalidateQueries({ queryKey: ["recibo", id] });
    qc.invalidateQueries({ queryKey: ["vendas"] });
    qc.invalidateQueries({ queryKey: ["produtos_ativos"] });
    qc.invalidateQueries({ queryKey: ["caixa_movimentos"] });
  }

  /**
   * "Enviar para a cozinha" (o banco separa e marca só o que falta; imprime o que voltou) ou
   * "Reimprimir comanda" (tudo, sem marcar). `automatico`: a impressão depois de finalizar, sem aviso
   * quando não há nada para a cozinha.
   */
  async function enviarCozinha(id: string, todos: boolean, automatico = false) {
    setImprimindoCozinha(true);
    try {
      const imprimiu = await imprimirComandaCozinha(id, { todos });
      if (imprimiu || automatico) return;
      toast.info(todos ? "Nenhum item desta venda vai para a cozinha."
        : "Nada novo para a cozinha: os itens já foram enviados (talvez por outro aparelho).");
    } catch (err: any) {
      toast.error(err?.message ?? "Não foi possível imprimir a comanda da cozinha.");
    } finally {
      setImprimindoCozinha(false);
      if (pendentesRef.current === 0) qc.invalidateQueries({ queryKey: ["venda", id] });
    }
  }

  async function cancelar() {
    if (!currentVendaId) return onClose();
    // Venda reaberta pelo "Voltar" (já teve pagamento): conta como finalizada para cancelar.
    let reaberta: boolean;
    try {
      reaberta = await vendaTemLancamentos(currentVendaId);
    } catch (err) {
      return toast.error(err instanceof Error ? err.message : "Não foi possível conferir a venda.");
    }
    if (reaberta) {
      setMotivoCancelamento("");
      setCancelando("motivo");
      return;
    }
    if (!confirm("Cancelar esta venda?")) return;
    try {
      await cancelarVenda(currentVendaId, {});
    } catch (err) {
      return toast.error(err instanceof Error ? err.message : "Não foi possível cancelar a venda.");
    }
    toast.success("Venda cancelada");
    qc.invalidateQueries({ queryKey: ["vendas"] });
    onClose();
  }

  function confirmarMotivoCancelamento() {
    if (motivoCancelamento.trim().length < 3) return toast.error("Informe o motivo do cancelamento.");
    if (isAdminOrManager) void gravarCancelamento(null);
    else setCancelando("autorizacao");
  }

  // Cancelar a venda reaberta: o banco pede o motivo e o código (cancelar_venda, 0062) e grava a auditoria.
  async function gravarCancelamento(token: string | null) {
    if (!currentVendaId) return;
    setGravandoCancelamento(true);
    try {
      await cancelarVenda(currentVendaId, { motivo: motivoCancelamento.trim(), autorizacao: token });
    } catch (err) {
      setCancelando("motivo");
      return toast.error(err instanceof Error ? err.message : "Não foi possível cancelar a venda.");
    } finally {
      setGravandoCancelamento(false);
    }
    setCancelando(null);
    setMotivoCancelamento("");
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
    aberturaRef.current += 1;
    // Criação em andamento: espera terminar (o onVendaCreated em curso conclui) antes de descartar.
    const criando = creatingVendaRef.current;
    if (criando) await criando.catch(() => null);
    const id = currentVendaId ?? criadaRef.current;
    // Não registra vendas vazias (R$ 0,00): se nada foi adicionado, remove o rascunho. Sem a
    // venda carregada, só descarta a que este editor criou; o banco recusa venda com item.
    const vazia = venda ? (venda as any).status === "aberta" && itens.length === 0 : !!id && id === criadaRef.current;
    criadaRef.current = null;
    if (!finalized && id && vazia) {
      try {
        // Vazia e não apagada: a venda já teve pagamento (reaberta pelo "Voltar"). Ela fica aberta.
        if (!(await descartarRascunho(id))) {
          toast.warning(`Venda reaberta #${(venda as any)?.numero ?? ""}: finalize ou cancele (com o gerente) antes de fechar o caixa. `
            + "Ela já teve pagamento e continua aberta; aparece em Caixa, em \"Vendas reabertas\". "
            + "Para encerrá-la, abra a venda e use Cancelar venda (pede o motivo e a autorização do gerente).", { duration: 10_000 });
        }
      } catch (err: any) {
        toast.error(err?.message ?? "Não foi possível descartar a venda vazia.");
      }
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
        <DialogContent className="max-w-4xl max-h-[92vh] p-3 overflow-y-auto flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between pr-6">
              <span>
                Venda #{(venda as any)?.numero ?? "—"}{" "}
                <Badge variant="outline" className="ml-2 capitalize">{vendaTipo}</Badge>
                {((venda as any)?.mesa_numero || draft?.mesaNumero) && <Badge className="ml-2">Mesa {(venda as any)?.mesa_numero ?? draft?.mesaNumero}</Badge>}
                {!((venda as any)?.mesa_numero || draft?.mesaNumero) && ((venda as any)?.comanda_nome || draft?.comandaNome) && <Badge className="ml-2 max-w-full whitespace-normal break-words">{(venda as any)?.comanda_nome ?? draft?.comandaNome}</Badge>}
              </span>
              <Badge variant={vendaStatus === "finalizada" ? "default" : "secondary"} className="capitalize">
                {vendaStatus}
              </Badge>
            </DialogTitle>
            <DialogDescription asChild>
              <div className="flex flex-wrap items-center gap-2 pt-0">
                <span className="text-sm">Cliente:</span>
                <ClienteCombobox
                  value={((venda as any)?.cliente_id ?? draftClienteId) || null}
                  onChange={(id) => setCliente(id)}
                  options={clientes as any[]}
                  disabled={!canEdit || finalizando}
                  placeholder="Consumidor não identificado"
                  triggerClassName="w-full sm:w-[260px]"
                />
              </div>
            </DialogDescription>
          </DialogHeader>

          {/* shrink-0: com min-h-0 a coluna encolhia no diálogo de altura máxima e a lista de
              produtos (h-52) passava por cima do Desconto; agora quem rola é o diálogo. */}
          <div className="grid md:grid-cols-2 gap-3 mt-2 shrink-0">
            <div>
              <Label>Buscar produto</Label>
              <Input placeholder="Digite código ou descrição..." value={busca} onChange={(e) => setBusca(e.target.value)} />
              {estadoOpcoes === "erro" && (
                <p className="mt-1 text-xs text-destructive" role="alert">
                  Opções dos produtos não carregaram; os produtos ficam bloqueados.{" "}
                  <button type="button" className="underline" onClick={() => void catalogoQuery.refetch()}>Tentar de novo</button>
                </p>
              )}
              <ScrollArea className="h-52 mt-1 border rounded-md">
                <div className="divide-y">
                  {filtrados.map((p: any) => {
                    const temLoja = Number(p.preco_loja) > 0;
                    return (
                      <div key={p.id} className="p-2 flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium break-words line-clamp-2">{p.descricao}</p>
                          <p className="text-xs text-muted-foreground">{p.codigo} · estoque {Number(p.estoque_atual)} {p.unidade}</p>
                        </div>
                        <div className="flex items-center gap-1 sm:shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!canEdit || finalizando || opcoesIndisponiveis}
                            onClick={() => escolherProduto(p, "deposito")}
                            title="Adicionar com preço de estabelecimento"
                            className="h-auto min-h-10 flex-1 flex flex-col leading-tight py-1 px-2 sm:flex-none"
                          >
                            <span className="text-[10px] uppercase text-muted-foreground">Estabelecimento</span>
                            <span className="text-xs font-semibold">{rotuloPrecoBalcao(catalogoOpcoes, { id: p.id, preco_venda: Number(p.preco_venda) })}</span>
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!canEdit || finalizando || !temLoja || opcoesIndisponiveis}
                            onClick={() => escolherProduto(p, "loja")}
                            title={temLoja ? "Adicionar com preço de loja" : "Preço de loja não cadastrado"}
                            className="h-auto min-h-10 flex-1 flex flex-col leading-tight py-1 px-2 sm:flex-none"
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
                    <div key={i.id} className="p-2 flex flex-wrap items-center gap-2">
                      {/* No celular o nome ocupa a linha inteira; quantidade, total e ações vão abaixo. */}
                      <div className="basis-full min-w-0 sm:basis-auto sm:flex-1">
                        <p className="text-sm font-medium break-words">{i.produto?.descricao}</p>
                        {linhasDasEscolhas(i.escolhas ?? null).map((linha, k) => (
                          <p key={k} className="text-xs text-muted-foreground">{linha}</p>
                        ))}
                        {i.observacoes && <p className="text-xs font-semibold text-primary">OBS: {i.observacoes}</p>}
                        <p className="text-xs text-muted-foreground">{fmt(Number(i.preco_unitario))} cada</p>
                        {canEdit && avisosEstoqueDaLinha(i, unidadesDaVenda, estoqueDosProdutos).map((aviso, k) => (
                          <p key={k} className="text-xs text-warning">{aviso}</p>
                        ))}
                      </div>
                      <Input
                        type="text"
                        inputMode="decimal"
                        className="w-20 h-10 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                        value={i.quantidade}
                        onFocus={(e) => e.target.select()}
                        onClick={(e) => (e.target as HTMLInputElement).select()}
                        onChange={(e) => {
                          const v = e.target.value.replace(",", ".");
                          if (v === "" || /^\d*\.?\d*$/.test(v)) updQtd(i.id, Number(v || 0));
                        }}
                        disabled={!canEdit || finalizando || String(i.id).startsWith(PREFIXO_OTIMISTA)}
                      />
                      <span className="ml-auto text-sm font-semibold whitespace-nowrap text-right sm:ml-0 sm:w-20">
                        {fmt(Number(i.quantidade) * Number(i.preco_unitario))}
                      </span>
                      <Button size="icon" variant="ghost" title="Observação" aria-label="Observação" className="h-11 w-11 shrink-0"
                              onClick={() => setObsItem({ id: i.id, texto: i.observacoes ?? "" })}
                              disabled={!canEdit || finalizando || String(i.id).startsWith(PREFIXO_OTIMISTA)}>
                        <MessageSquare className="h-4 w-4" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-11 w-11 shrink-0" aria-label="Remover item" onClick={() => updQtd(i.id, 0)} disabled={!canEdit || finalizando || String(i.id).startsWith(PREFIXO_OTIMISTA)}>
                        <Trash2 className="h-4 w-4" />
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
              <CurrencyInput value={desconto} onChange={setDesconto} disabled={!canEdit || finalizando} />
            </div>
            {vendaTipo === "entrega" && (
              <div>
                <Label>Taxa entrega</Label>
                <CurrencyInput value={taxaEntrega} onChange={setTaxaEntrega} disabled={!canEdit || finalizando || taxaEstado === "calculando"} />
                {taxaEstado === "calculando" && <p className="text-xs text-muted-foreground mt-1">Calculando...</p>}
                {taxaEstado === "fora" && <p className="text-xs text-destructive mt-1">Fora da área de entrega</p>}
                {taxaEstado === "erro" && currentVendaId && (
                  <p className="text-xs text-destructive mt-1">
                    Taxa não calculada.{" "}
                    <button type="button" className="underline" onClick={() => { taxaPedidaRef.current = null; void recalcularTaxa(currentVendaId); }}>
                      Tentar de novo
                    </button>
                  </p>
                )}
                {taxaEstado === "sugerida" && <p className="text-xs text-muted-foreground mt-1">Taxa padrão da loja (distância não calculada)</p>}
              </div>
            )}
            <div className="flex items-end md:col-start-4">
              <div className="ml-auto text-right">
                <p className="text-xs text-muted-foreground">Subtotal {fmt(totais.subtotal)}</p>
                {totais.taxaServico > 0 && <p className="text-xs text-muted-foreground">Serviço (10%) {fmt(totais.taxaServico)}</p>}
                <p className="text-2xl font-bold">{fmt(total)}</p>
              </div>
            </div>
          </div>

          {vendaTipo === "mesa" && canEdit && (
            <div className="flex items-center gap-2 mt-2 p-2 border rounded-md bg-muted/30">
              <Checkbox
                id="taxa-servico"
                checked={taxaServico}
                onCheckedChange={(v) => setTaxaServico(!!v)}
                disabled={!canEdit || finalizando}
              />
              <Label htmlFor="taxa-servico" className="cursor-pointer flex-1 text-sm">
                Incluir Taxa de serviço - 10%
              </Label>
              {taxaServico && <span className="text-sm font-semibold">+ {fmt(totais.taxaServico)}</span>}
            </div>
          )}

          {canEdit && (
            <div className="mt-2">
              <PagamentoDividido total={total} partes={partes} onChange={setPartes} fiadoPermitido={fiadoPermitido} disabled={finalizando} />
            </div>
          )}

          {comandaLigada && currentVendaId && (vendaStatus === "aberta" || vendaStatus === "finalizada") && (
            <>
              {botaoCozinha.aviso && <p className="mt-2 text-xs text-warning" role="status">{botaoCozinha.aviso}</p>}
              <div className="flex flex-wrap gap-2 mt-2 shrink-0">
                {botaoCozinha.mostrar && (
                  <Button variant="secondary" className="min-w-[140px] flex-1" onClick={() => void enviarCozinha(currentVendaId, false)}
                          disabled={imprimindoCozinha || finalizando || !botaoCozinha.ligado}>
                    <ChefHat className="h-4 w-4 mr-2" />{botaoCozinha.rotulo}
                  </Button>
                )}
                <Button variant="outline" className={botaoCozinha.mostrar ? "min-w-[140px] flex-1 sm:flex-none" : "flex-1"} onClick={() => void enviarCozinha(currentVendaId, true)} disabled={imprimindoCozinha || finalizando}>
                  Reimprimir comanda
                </Button>
              </div>
            </>
          )}

          {/* No celular a ação principal (finalizar / comprovante) ganha a linha inteira. */}
          <div className="flex flex-wrap gap-2 mt-2 shrink-0">
            <Button variant="outline" onClick={handleClose} className="flex-1"><X className="h-4 w-4 mr-2" />Fechar</Button>
            {canEdit && (
              <>
                <Button variant="destructive" onClick={cancelar}>Cancelar venda</Button>
                <Button onClick={finalizar} disabled={finalizando || taxaPendente} className="h-12 basis-full sm:h-10 sm:basis-0 sm:flex-1"><Receipt className="h-4 w-4 mr-2" />{finalizando ? "Finalizando..." : "Finalizar e imprimir"}</Button>
              </>
            )}
            {vendaStatus === "finalizada" && (
              <>
                {nfceOn && (
                  <Button variant="secondary" onClick={() => setConfirmarNfce(true)} disabled={emitindo}>
                    {emitindo ? "Emitindo..." : "Emitir NFC-e"}
                  </Button>
                )}
                <Button onClick={() => setReciboId(currentVendaId)} className="h-12 basis-full sm:h-10 sm:basis-0 sm:flex-1"><Receipt className="h-4 w-4 mr-2" />Imprimir comprovante</Button>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {folha && catalogoOpcoes && (
        <EscolhasSheet
          produto={folha.produto}
          catalogo={catalogoOpcoes}
          modo={folha.modo}
          onClose={() => setFolha(null)}
          onConfirmar={(r) => {
            const { produto, modo } = folha;
            setFolha(null);
            const embalagem = catalogoOpcoes.embalagens.find((e) => e.id === r.embalagemId) ?? null;
            void addItem(produto, modo, {
              escolhas: r.escolhas, embalagemId: r.embalagemId, observacao: r.observacao, quantidade: r.quantidade,
              previa: r.previa, retrato: retratoDaPrevia(catalogoOpcoes, produto.id, r.escolhas, embalagem),
            });
          }}
        />
      )}

      <Dialog open={!!obsItem} onOpenChange={(v) => !v && !salvandoObs && setObsItem(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Observação</DialogTitle>
            <DialogDescription>Aparece no cupom e na comanda da cozinha.</DialogDescription>
          </DialogHeader>
          <Textarea rows={3} maxLength={OBSERVACAO_MAX} value={obsItem?.texto ?? ""} autoFocus
                    onChange={(e) => setObsItem((o) => (o ? { ...o, texto: e.target.value.slice(0, OBSERVACAO_MAX) } : o))}
                    placeholder="Ex.: sem cebola" />
          <p className="text-right text-xs text-muted-foreground">{(obsItem?.texto ?? "").length}/{OBSERVACAO_MAX}</p>
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setObsItem(null)} disabled={salvandoObs}>Cancelar</Button>
            <Button className="flex-1" onClick={salvarObservacao} disabled={salvandoObs}>{salvandoObs ? "Salvando..." : "Salvar"}</Button>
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

      <AlertDialog open={!!avisoFiado} onOpenChange={(o) => {
        if (o) return;
        setAvisoFiado(null);
        // Fechar sem "Continuar" (Cancelar, Esc, fora) desiste da finalização.
        if (!continuarFiadoRef.current) setFinalizando(false);
        continuarFiadoRef.current = false;
      }}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>Fiado acima do limite</AlertDialogTitle>
            <AlertDialogDescription>
              {avisoFiado?.fiado && <>O cliente deve {fmt(Number(avisoFiado.fiado.saldo))} e vai ficar devendo {fmt(Number(avisoFiado.fiado.depois))}, acima do limite de {fmt(Number(avisoFiado.fiado.limite))}.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { const c = avisoFiado; continuarFiadoRef.current = true; setAvisoFiado(null); if (c) seguirFinalizacao(c); }}>Continuar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {cancelando === "motivo" && currentVendaId && (
        <Dialog open onOpenChange={(o) => { if (!o && !gravandoCancelamento) setCancelando(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Cancelar venda nº {(venda as any)?.numero}</DialogTitle>
              <DialogDescription>Esta venda já teve pagamento (voltou do cupom). Cancelar pede o motivo e a autorização do gerente.</DialogDescription>
            </DialogHeader>
            <Label htmlFor="venda-cancelamento-motivo">Motivo</Label>
            <Textarea id="venda-cancelamento-motivo" value={motivoCancelamento} onChange={(e) => setMotivoCancelamento(e.target.value)} autoFocus disabled={gravandoCancelamento} />
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setCancelando(null)} disabled={gravandoCancelamento}>Voltar</Button>
              <Button variant="destructive" className="flex-1" onClick={confirmarMotivoCancelamento} disabled={gravandoCancelamento}>{gravandoCancelamento ? "Cancelando..." : "Cancelar venda"}</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {cancelando === "autorizacao" && currentVendaId && (
        <AutorizacaoGerenteDialog
          alvo={{ kind: "venda", id: currentVendaId, action: "cancelar" }}
          motivos={["cancelamento"]}
          onAutorizado={(token) => void gravarCancelamento(token)}
          onClose={() => setCancelando("motivo")}
        />
      )}

      {autorizacao && currentVendaId && (
        <AutorizacaoGerenteDialog
          alvo={{ kind: "venda", id: currentVendaId, action: "finalizar" }}
          motivos={autorizacao.motivos}
          valores={autorizacao.valores}
          referencias={autorizacao.referencias}
          onAutorizado={(token) => { setAutorizacao(null); void gravarFinalizacao(token); }}
          onClose={() => { setAutorizacao(null); setFinalizando(false); }}
        />
      )}

      <ReciboDialog
        vendaId={reciboId}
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
            setPartes([{ forma: "dinheiro", valor: 0 }]);
            setTaxaServico(false);
            onClose();
            onFinalized?.();
          }
        }}
      />
    </>
  );
}
