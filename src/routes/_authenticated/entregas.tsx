import { notificarStatusEntrega, notificarEntregador } from "@/lib/push.functions";
import { prepararDestinoRastreio, listarEntregasEmRotaEquipe } from "@/lib/tracking.functions";
import { trackingUrl, rastreioWhatsAppUrl, statusEntregaWhatsAppUrl, mensagemStatusEntrega } from "@/lib/tracking.shared";
import { ReciboDialog } from "@/components/ReciboDialog";
import { sincronizarTraccarEntrega } from "@/lib/traccar.functions";
import { useServerFn } from "@tanstack/react-start";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useCaixaAberto } from "@/hooks/useCaixaAberto";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Truck, AlertCircle, Share2, Pencil } from "lucide-react";
import { CashCorrectionDialog } from "@/components/CashCorrectionDialog";
import { podeCorrigirVendaDaEntrega, type CorrectionTarget } from "@/lib/cash-correction-rules";
import { useEntregadoresOnline } from "@/hooks/useEntregadoresOnline";
import { VendaEditor } from "@/components/VendaEditor";
import { ClienteCombobox } from "@/components/ClienteCombobox";
import { EnderecoFields, emptyEndereco, type EnderecoData } from "@/components/EnderecoFields";
import { CurrencyInput } from "@/components/CurrencyInput";
import { toast } from "sonner";
import { format } from "date-fns";
import { appMessage } from "@/components/AppMessage";
import { PedidosAppPendentes } from "@/components/PedidosAppPendentes";
import { useAuth } from "@/hooks/useAuth";
import { buscarEquipeResumo } from "@/lib/equipe-resumo";
import { MSG_SEM_PERMISSAO } from "@/lib/acesso.shared";
import { imprimirComandaCozinha } from "@/lib/comanda-cozinha";

export const Route = createFileRoute("/_authenticated/entregas")({
  head: () => ({ meta: [
    { title: "Entregas — Entregas.net.br" },
    { name: "description", content: "Gerencie pedidos e a disponibilidade de entregas do estabelecimento." },
    { property: "og:title", content: "Entregas — Entregas.net.br" },
    { property: "og:description", content: "Gerencie pedidos e a disponibilidade de entregas do estabelecimento." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  validateSearch: (s: Record<string, unknown>) => ({
    pedido: typeof s.pedido === "string" ? s.pedido : undefined,
  }),
  component: EntregasPage,
});

const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const STATUS_LABEL: Record<string, string> = {
  pendente: "Pendente",
  recebido: "Pedido recebido",
  preparando: "Pedido sendo preparado",
  em_rota: "Saiu para entrega",
  entregue: "Seu pedido foi entregue",
  cancelada: "Pedido cancelado",
};
const STATUS_COLOR: Record<string, string> = {
  pendente: "bg-blue-600 text-white hover:bg-blue-600",
  recebido: "bg-sky-500 text-white hover:bg-sky-500",
  preparando: "bg-orange-500 text-white hover:bg-orange-500",
  em_rota: "bg-yellow-400 text-black hover:bg-yellow-400",
  entregue: "bg-green-600 text-white hover:bg-green-600",
  cancelada: "bg-red-600 text-white hover:bg-red-600",
};

function EntregasPage() {
  const avisarEntregador = useServerFn(notificarEntregador);
  const avisarStatus = useServerFn(notificarStatusEntrega);
  const prepararDestino = useServerFn(prepararDestinoRastreio);
  const sincronizarTraccar = useServerFn(sincronizarTraccarEntrega);
  const qc = useQueryClient();
  const { depositoId } = useDepositoAtual();
  // Faixas de taxa ficam em empresa_config: só gerente, admin ou Master gravam (0051).
  const { isAdminOrManager } = useAuth();
  const navigate = Route.useNavigate();
  const { pedido: pedidoIdParam } = Route.useSearch();
  const { data: caixa } = useCaixaAberto();
  const [vendaId, setVendaId] = useState<string | null>(null);
  // Correção autorizada (lápis) da venda finalizada da entrega: o mesmo diálogo do caixa.
  const [correcao, setCorrecao] = useState<CorrectionTarget | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [openNew, setOpenNew] = useState(false);
  const [pendingEntrega, setPendingEntrega] = useState<any>(null);
  const entregadorPendenteRef = useRef<{ vendaId: string; entregaId: string; entregadorId: string | null } | null>(null);
  const [pedidoOrigemId, setPedidoOrigemId] = useState<string | null>(null);
  const [pedidoOrigemTaxa, setPedidoOrigemTaxa] = useState<number | undefined>();

  function limparPedidoOrigem() {
    setPedidoOrigemId(null); setPedidoOrigemTaxa(undefined);
  }

  const [clienteId, setClienteId] = useState<string>("");
  const [entregadorId, setEntregadorId] = useState<string>("");
  const [destinatario, setDestinatario] = useState("");
  const [telefone, setTelefone] = useState("");
  const [referencia, setReferencia] = useState("");
  const [endereco, setEndereco] = useState<EnderecoData>(emptyEndereco);
  // Quando o endereço já foi preenchido a partir de um pedido do App (snapshot),
  // evita que a troca de clienteId sobrescreva com o endereço principal do cadastro.
  const skipClienteAutofillRef = useRef(false);

  // A equipe não lê funcionarios (0051): os entregadores vêm de equipe_resumo, pelo nível do cargo.
  const { data: entregadores = [] } = useQuery({
    queryKey: ["entregadores_ativos", depositoId],
    enabled: !!depositoId,
    queryFn: async () => (await buscarEquipeResumo()).filter((f) => f.ativo && f.nivel === "entregador"),
  });

  const online = useEntregadoresOnline(depositoId);
  const itemEntregador = (f: any) => (
    <SelectItem key={f.id} value={f.id}>
      <span className="flex items-center gap-2">
        <span aria-label={online.has(f.id) ? "online" : "off-line"} className={`inline-block h-2.5 w-2.5 rounded-full ${online.has(f.id) ? "bg-success" : "bg-destructive"}`} />
        {f.nome}
      </span>
    </SelectItem>
  );

  async function trocarEntregador(entregaId: string, novoId: string) {
    const { error } = await supabase.from("entregas").update({ entregador_id: novoId } as any).eq("id", entregaId);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["entregas"] });
    avisarEntregador({ data: { entregaId } }).then((r) => {
      if (r.semAcesso) appMessage.info("Este entregador ainda não tem acesso ao app. Vincule o acesso no cadastro da equipe para receber os avisos.");
    }).catch(() => appMessage.info("Não foi possível enviar o aviso ao entregador."));
  }

  const { data: clientes = [] } = useQuery({
    queryKey: ["clientes_basico"],
    queryFn: async () => {
      const { data } = await supabase.from("clientes").select("id, nome, telefone, cep, logradouro, numero, complemento, bairro, cidade, uf, ponto_referencia").eq("ativo", true).order("nome");
      return data ?? [];
    },
  });

  const { data: enderecosCliente = [] } = useQuery({
    queryKey: ["cliente_enderecos", clienteId],
    enabled: !!clienteId,
    queryFn: async () => {
      const { data } = await supabase
        .from("cliente_enderecos")
        .select("*")
        .eq("cliente_id", clienteId)
        .order("created_at", { ascending: true });
      return data ?? [];
    },
  });
  const [enderecoSelecionado, setEnderecoSelecionado] = useState<string>("principal");

  const { data: taxaCfg } = useQuery({
    queryKey: ["entrega_config", depositoId],
    enabled: !!depositoId,
    queryFn: async () => {
      if (!depositoId) return null;
      const { data } = await supabase
        .from("empresa_config")
        .select("taxa_entrega_padrao, distancia_maxima_km, faixa_1_km, faixa_1_taxa, faixa_2_km, faixa_2_taxa, faixa_3_km, faixa_3_taxa, entregas_habilitadas")
        .eq("deposito_id", depositoId)
        .maybeSingle();
      return {
        taxa: Number((data as any)?.taxa_entrega_padrao ?? 0),
        distancia: Number((data as any)?.distancia_maxima_km ?? 0),
        faixas: [1, 2, 3].map((i) => ({
          km: Number((data as any)?.[`faixa_${i}_km`] ?? 0),
          taxa: Number((data as any)?.[`faixa_${i}_taxa`] ?? 0),
        })),
        habilitadas: data?.entregas_habilitadas ?? true,
      };
    },
  });
  const [salvandoDisponibilidade, setSalvandoDisponibilidade] = useState(false);
  async function alternarEntregas() {
    if (!depositoId || !taxaCfg || salvandoDisponibilidade) return;
    setSalvandoDisponibilidade(true);
    try {
      const { error } = await supabase.rpc("definir_entregas_habilitadas", {
        _deposito_id: depositoId, _habilitadas: !taxaCfg.habilitadas,
      });
      if (error) { appMessage.error("Não foi possível alterar a disponibilidade das entregas. Verifique sua permissão e a configuração da empresa."); return; }
      await qc.invalidateQueries({ queryKey: ["entrega_config", depositoId] });
      await qc.invalidateQueries({ queryKey: ["disponibilidade-entregas", depositoId] });
    } finally { setSalvandoDisponibilidade(false); }
  }
  const [faixas, setFaixas] = useState<Array<{ km: number; taxa: number }>>([
    { km: 0, taxa: 0 }, { km: 0, taxa: 0 }, { km: 0, taxa: 0 },
  ]);
  useEffect(() => {
    if (taxaCfg) {
      setFaixas(taxaCfg.faixas);
    }
  }, [taxaCfg]);

  /** Salva uma faixa de distância/taxa (colunas faixa_N_km / faixa_N_taxa). */
  async function salvarFaixa(indice: number, campo: "km" | "taxa", v: number) {
    if (!isAdminOrManager) return;
    setFaixas((prev) => prev.map((f, i) => (i === indice ? { ...f, [campo]: v || 0 } : f)));
    const { data: gravadas, error } = await supabase
      .from("empresa_config")
      .update({ [`faixa_${indice + 1}_${campo}`]: v || 0 } as any)
      .eq("deposito_id", depositoId!)
      .select("deposito_id");
    // Sem linha devolvida, o RLS não deixou gravar (sem erro): avisa em vez de fingir sucesso.
    if (error) toast.error(error.message);
    else if (!gravadas?.length) {
      toast.error(MSG_SEM_PERMISSAO);
      if (taxaCfg) setFaixas(taxaCfg.faixas);
    } else {
      await qc.invalidateQueries({ queryKey: ["entrega_config", depositoId] });
      await qc.invalidateQueries({ queryKey: ["entrega_config"] });
    }
  }


  const { data: entregas = [], error: entregasError } = useQuery({
    queryKey: ["entregas", depositoId],
    enabled: !!depositoId,
    queryFn: async () => {
      if (!depositoId) return [];
      const { data, error } = await supabase
        .from("entregas")
        .select("*, venda:vendas(id, numero, total, status, sessao_caixa_id, created_at, cliente:clientes(nome))")
        .eq("deposito_id", depositoId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const listarEmRota = useServerFn(listarEntregasEmRotaEquipe);
  const temEmRota = (entregas as any[]).some((e) => e.status === "em_rota");
  const { data: linksRastreio, isFetching: buscandoRastreio } = useQuery({
    queryKey: ["entregas-links-rastreio", depositoId, (entregas as any[]).filter((e) => e.status === "em_rota").map((e) => e.id).join(",")],
    enabled: !!depositoId && temEmRota,
    queryFn: async () => {
      const lista = await listarEmRota({ data: { depositoId: depositoId! } });
      return new Map(lista.filter((x) => x.token).map((x) => [x.id, trackingUrl(x.token!)]));
    },
  });

  useEffect(() => {
    if (!clienteId) return;
    if (skipClienteAutofillRef.current) {
      // Endereço veio de um pedido do App — respeita o snapshot escolhido pelo cliente.
      skipClienteAutofillRef.current = false;
      return;
    }
    const c: any = (clientes as any[]).find((x) => x.id === clienteId);
    if (!c) return;
    setDestinatario(c.nome ?? "");
    setTelefone(c.telefone ?? "");
    setReferencia(c.ponto_referencia ?? "");
    setEnderecoSelecionado("principal");
    setEndereco({
      cep: c.cep ?? "", logradouro: c.logradouro ?? "", numero: c.numero ?? "",
      complemento: c.complemento ?? "", bairro: c.bairro ?? "", cidade: c.cidade ?? "", uf: c.uf ?? "",
    });
  }, [clienteId, clientes]);

  function aplicarEnderecoSelecionado(key: string) {
    setEnderecoSelecionado(key);
    if (key === "principal") {
      const c: any = (clientes as any[]).find((x) => x.id === clienteId);
      if (!c) return;
      setReferencia(c.ponto_referencia ?? "");
      setEndereco({
        cep: c.cep ?? "", logradouro: c.logradouro ?? "", numero: c.numero ?? "",
        complemento: c.complemento ?? "", bairro: c.bairro ?? "", cidade: c.cidade ?? "", uf: c.uf ?? "",
      });
      return;
    }
    const e: any = (enderecosCliente as any[]).find((x) => x.id === key);
    if (!e) return;
    setReferencia(e.ponto_referencia ?? "");
    setEndereco({
      cep: e.cep ?? "", logradouro: e.logradouro ?? "", numero: e.numero ?? "",
      complemento: e.complemento ?? "", bairro: e.bairro ?? "", cidade: e.cidade ?? "", uf: e.uf ?? "",
    });
  }

  // Pré-preenche a partir de um pedido do App (?pedido=uuid)
  useEffect(() => {
    if (!pedidoIdParam) return;
    let cancel = false;
    (async () => {
      if (!depositoId) return;
      const { data: p, error } = await supabase
        .from("pedidos_app")
        .select("*")
        .eq("id", pedidoIdParam)
        .eq("deposito_id", depositoId)
        .maybeSingle();
      if (cancel) return;
      if (error || !p) { appMessage.error("Não foi possível abrir o pedido neste estabelecimento. Atualize a lista e tente novamente."); return; }
      if (p.venda_id) {
        limparPedidoOrigem(); setPendingEntrega(null); setVendaId(p.venda_id); setEditorOpen(true);
        navigate({ to: "/entregas", search: { pedido: undefined }, replace: true });
        return;
      }
      if (p.status !== "pendente") { appMessage.info("Este pedido já foi atendido. Confira a lista de entregas."); return; }
      const pAny = p as any;
      if (pAny.cliente_id) {
        skipClienteAutofillRef.current = true;
        setClienteId(pAny.cliente_id);
      }
      setDestinatario(pAny.cliente_nome ?? "");
      setTelefone(pAny.cliente_telefone ?? "");
      setReferencia(pAny.cliente_ponto_referencia ?? "");
      setEndereco({
        cep: pAny.cliente_cep ?? "",
        logradouro: pAny.cliente_logradouro ?? "",
        numero: pAny.cliente_numero ?? "",
        complemento: pAny.cliente_complemento ?? "",
        bairro: pAny.cliente_bairro ?? "",
        cidade: pAny.cliente_cidade ?? "",
        uf: pAny.cliente_uf ?? "",
      });
      setPedidoOrigemId(pAny.id);
      setPedidoOrigemTaxa(Number(p.taxa_entrega));
      setOpenNew(true);

      // limpa o parâmetro da URL sem recarregar
      navigate({ to: "/entregas", search: {} as any, replace: true });
    })();
    return () => {
      cancel = true;
    };
  }, [pedidoIdParam, navigate, depositoId]);

  async function criarEntrega() {
    if (!caixa) return toast.error("Abra o caixa primeiro");
    if (!destinatario || !endereco.logradouro) return toast.error("Informe destinatário e endereço");
    if (!entregadorId) return toast.error("Selecione o entregador");
    setPendingEntrega({
      clienteId: clienteId || null, destinatario, telefone, referencia,
      entregador_id: entregadorId || null,
      cep: endereco.cep, logradouro: endereco.logradouro, numero: endereco.numero,
      complemento: endereco.complemento, bairro: endereco.bairro, cidade: endereco.cidade, uf: endereco.uf,
    });
    setOpenNew(false);
    setVendaId(null);
    setEditorOpen(true);
    setClienteId(""); setEntregadorId(""); setDestinatario(""); setTelefone(""); setReferencia(""); setEndereco(emptyEndereco);
  }

  async function atribuirEntregadorAposFinalizar(vendaId: string) {
    const p = entregadorPendenteRef.current;
    if (!p || p.vendaId !== vendaId || !p.entregadorId) return;
    entregadorPendenteRef.current = null;
    const { error } = await supabase.from("entregas").update({ entregador_id: p.entregadorId } as any).eq("id", p.entregaId);
    if (error) { appMessage.info("A venda foi finalizada, mas não foi possível vincular o entregador. Selecione-o na lista de entregas."); return; }
    avisarEntregador({ data: { entregaId: p.entregaId } }).then((r) => {
      if (r.semAcesso) appMessage.info("Este entregador ainda não tem acesso ao app. Vincule o acesso no cadastro da equipe para receber os avisos.");
    }).catch(() => appMessage.info("A entrega foi criada, mas não foi possível enviar o aviso ao entregador."));
    qc.invalidateQueries({ queryKey: ["entregas"] });
  }

  async function vincularEntrega(vendaId: string) {
    if (!pendingEntrega) return;
    if (pedidoOrigemId) {
      const { data: entregaId, error } = await supabase.rpc("vincular_pedido_app", {
        _pedido: pedidoOrigemId, _venda: vendaId, _endereco: pendingEntrega,
      });
      if (error || !entregaId) throw new Error(error?.message ?? "Não foi possível atender o pedido; ele permanece na lista para nova tentativa.");
      entregadorPendenteRef.current = { vendaId, entregaId, entregadorId: pendingEntrega.entregador_id };
      limparPedidoOrigem();
      setVendaId(vendaId);
      await qc.invalidateQueries({ queryKey: ["pedidos-app-pendentes"] });
      await qc.invalidateQueries({ queryKey: ["entregas"] });
      await qc.invalidateQueries({ queryKey: ["venda", vendaId] });
      // Pedido do app aceito: a comanda da cozinha sai sozinha depois que a venda aparece (Task 9).
      // imprimirComandaCozinha não imprime na loja sem comanda nem quando nada vai para a cozinha.
      void imprimirComandaCozinha(vendaId, {})
        .then((imprimiu) => { if (imprimiu) void qc.invalidateQueries({ queryKey: ["venda", vendaId] }); })
        .catch((e) => toast.error(e?.message ?? "Não foi possível imprimir a comanda da cozinha."));
      return;
    }
    const { data: novaEntrega, error } = await supabase.from("entregas").insert({
      venda_id: vendaId,
      destinatario: pendingEntrega.destinatario,
      telefone: pendingEntrega.telefone,
      referencia: pendingEntrega.referencia,
      entregador_id: null,
      cep: pendingEntrega.cep,
      logradouro: pendingEntrega.logradouro,
      numero: pendingEntrega.numero,
      complemento: pendingEntrega.complemento,
      bairro: pendingEntrega.bairro,
      cidade: pendingEntrega.cidade,
      uf: pendingEntrega.uf,
    } as any).select("id").single();
    if (error) throw new Error(error.message);
    // O entregador só é vinculado (e avisado) depois de "Finalizar e imprimir".
    if (novaEntrega) entregadorPendenteRef.current = { vendaId, entregaId: novaEntrega.id, entregadorId: pendingEntrega.entregador_id };

    setVendaId(vendaId);
    qc.invalidateQueries({ queryKey: ["entregas"] });
    await qc.invalidateQueries({ queryKey: ["venda", vendaId] });
    await qc.refetchQueries({ queryKey: ["venda", vendaId] });
  }


  // Status mudado nesta tela: o cartão oferece enviar o novo status ao cliente pelo WhatsApp
  // enquanto a entrega continuar nesse status ("pendente" não é aviso para o cliente).
  const [statusAlterado, setStatusAlterado] = useState<Record<string, string>>({});
  // "Pedido recebido": abre o recibo em PDF para compartilhar junto com a mensagem.
  const [reciboStatus, setReciboStatus] = useState<{ vendaId: string; texto: string; telefone: string | null } | null>(null);

  async function mudaStatus(id: string, status: string) {
    const patch: any = { status };
    if (status === "em_rota") patch.saiu_em = new Date().toISOString();
    if (status === "entregue") patch.entregue_em = new Date().toISOString();
    const { error } = await supabase.from("entregas").update(patch).eq("id", id);
    if (error) return toast.error(error.message);
    if (status !== "pendente") setStatusAlterado((atual) => ({ ...atual, [id]: status }));
    qc.invalidateQueries({ queryKey: ["entregas"] });
    void sincronizarTraccar({ data: { entregaId: id } }).catch(() => appMessage.info("O pedido foi atualizado. Não foi possível confirmar o comando do Traccar."));
    avisarStatus({ data: { entregaId: id } }).catch((e) => console.error("aviso push", e));
    if (status === "em_rota") prepararDestino({ data: { entregaId: id } }).catch(() => appMessage.info("Não foi possível localizar o destino no mapa. A entrega continuará normalmente."));
  }

  return (
    <div>
      <PageHeader title="Entregas" description="Pedidos com endereço de entrega." actions={<>
        <Button variant="outline" asChild><Link to="/minhas-entregas"><Truck className="h-4 w-4" />Minhas entregas</Link></Button>
        <Button onClick={() => { limparPedidoOrigem(); setOpenNew(true); }}><Plus className="h-4 w-4 mr-2" />Nova entrega</Button>
        <Button variant="outline" role="switch" aria-label="Fazendo entregas" aria-checked={taxaCfg?.habilitadas ?? true} disabled={!taxaCfg || salvandoDisponibilidade} onClick={alternarEntregas} className={taxaCfg?.habilitadas ? "border-success text-success" : "text-muted-foreground"}>
          <Truck className="h-4 w-4" />{taxaCfg?.habilitadas === false ? "Entregas pausadas" : "Fazendo entregas"}
        </Button>
      </>} />

      <Card className="mb-4">
        <CardContent className="p-3 space-y-3">
          <div className="space-y-2">
            <p className="text-sm font-semibold">Taxa de entrega por distância</p>
            {!isAdminOrManager && <p className="text-xs text-muted-foreground">Só o gerente altera as faixas.</p>}
            <div className="grid gap-x-3 gap-y-2 sm:grid-cols-3">
              {faixas.map((f, i) => (
                <div key={i} className="flex flex-nowrap items-center gap-1.5">
                  <Label className="text-sm whitespace-nowrap shrink-0">Até</Label>
                  <div className="w-20 shrink-0">
                    <Input
                      type="number"
                      min={0}
                      step="0.1"
                      aria-label={`Distância da faixa ${i + 1} (km)`}
                      value={f.km || ""}
                      placeholder="km"
                      disabled={!isAdminOrManager}
                      onChange={(e) => setFaixas((prev) => prev.map((x, j) => (j === i ? { ...x, km: Number(e.target.value) || 0 } : x)))}
                      onBlur={(e) => salvarFaixa(i, "km", Number(e.target.value) || 0)}
                    />
                  </div>
                  <span className="text-sm text-muted-foreground shrink-0">km</span>
                  <div className="w-24 shrink-0">
                    <CurrencyInput
                      value={String(f.taxa)}
                      aria-label={`Taxa da faixa ${i + 1}`}
                      disabled={!isAdminOrManager}
                      onChange={(n) => setFaixas((prev) => prev.map((x, j) => (j === i ? { ...x, taxa: Number(n) || 0 } : x)))}
                      onBlur={() => salvarFaixa(i, "taxa", faixas[i].taxa)}
                    />
                  </div>
                </div>
              ))}
            </div>

            <p className="text-xs text-muted-foreground">
              O app cobra a taxa da primeira faixa em que a distância do cliente couber. Pedidos além da maior distância informada aparecem como fora da área de entrega. Deixe em branco para não usar faixas.
            </p>
          </div>
        </CardContent>
      </Card>


      {!caixa && (
        <Card className="mb-4 border-amber-500/40 bg-amber-50/40">
          <CardContent className="p-4 flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-amber-600" />
            <p className="text-sm">Caixa fechado. <Link to="/caixa" className="underline">Abrir caixa</Link> para registrar entregas.</p>
          </CardContent>
        </Card>
      )}

      <PedidosAppPendentes />

      {entregasError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar as entregas. Atualize a página e tente novamente.</p> : entregas.length === 0 ? (
        <Card><CardContent className="p-10 text-center text-sm text-muted-foreground">
          <Truck className="h-10 w-10 mx-auto mb-2" />Nenhuma entrega registrada.
        </CardContent></Card>
      ) : (
        <div className="space-y-2">
          {(entregas as any[]).map((e) => (
            <Card key={e.id}>
              <CardContent className="p-3 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[200px]">
                  <p className="font-medium">#{e.venda?.numero} · {e.destinatario}</p>
                  <p className="text-xs text-muted-foreground">
                    {[e.logradouro, e.numero, e.bairro, e.cidade].filter(Boolean).join(", ")}
                  </p>
                  {e.telefone && <p className="text-xs text-muted-foreground">Tel: {e.telefone}</p>}
                </div>
                <Badge variant="outline">{format(new Date(e.created_at), "dd/MM HH:mm")}</Badge>
                <Badge className={STATUS_COLOR[e.status] ?? ""}>{fmt(Number(e.venda?.total ?? 0))}</Badge>
                {!["entregue", "cancelada"].includes(e.status) && (
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <Select value={e.entregador_id ?? ""} onValueChange={(v) => trocarEntregador(e.id, v)}>
                      <SelectTrigger className="h-10 w-full sm:h-8 sm:w-48" aria-label="Entregador"><SelectValue placeholder="Selecionar entregador" /></SelectTrigger>
                      <SelectContent>{(entregadores as any[]).map(itemEntregador)}</SelectContent>
                    </Select>
                    {e.aceite === "pendente" && <Badge variant="outline">Aguardando aceite</Badge>}
                    {e.aceite === "aceito" && <Badge variant="outline" className="border-success text-success">Aceita</Badge>}
                  </div>
                )}
                {/* Entrega cancelada é final (0064): sem seletor de status. */}
                {e.status === "cancelada" ? (
                  <Badge variant="outline" className={STATUS_COLOR.cancelada ?? ""}>{STATUS_LABEL.cancelada}</Badge>
                ) : (
                  <Select value={e.status} onValueChange={(v) => mudaStatus(e.id, v)}>
                    <SelectTrigger className="h-10 w-full sm:h-8 sm:w-56" aria-label="Status da entrega"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(STATUS_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
                {e.status === "em_rota" && linksRastreio?.get(e.id) && (
                  <Button size="sm" variant="outline" className="border-success text-success" asChild>
                    <a href={rastreioWhatsAppUrl(linksRastreio.get(e.id)!, e.telefone)} target="_blank" rel="noopener noreferrer"><Share2 className="h-4 w-4" />Enviar rastreio</a>
                  </Button>
                )}
                {statusAlterado[e.id] === e.status && (() => {
                  // Mensagem do status com o primeiro nome do cliente (cadastro, senão o destinatário).
                  const nome = e.venda?.cliente?.nome ?? e.destinatario;
                  const rastreio = e.status === "em_rota" ? linksRastreio?.get(e.id) ?? null : null;
                  const texto = mensagemStatusEntrega({ status: e.status, nome, rastreio });
                  if (!texto) return null;
                  const estilo = "h-10 border-success text-success sm:h-8";
                  if (e.status === "recebido" && e.venda?.id) {
                    return <Button size="sm" variant="outline" className={estilo} onClick={() => setReciboStatus({ vendaId: e.venda.id, texto, telefone: e.telefone ?? null })}><Share2 className="h-4 w-4" />Enviar status</Button>;
                  }
                  // Saiu para entrega: espera o link do rastreio carregar para ele ir na mensagem.
                  if (e.status === "em_rota" && !rastreio && buscandoRastreio) {
                    return <Button size="sm" variant="outline" className={estilo} disabled><Share2 className="h-4 w-4" />Preparando rastreio...</Button>;
                  }
                  return (
                    <Button size="sm" variant="outline" className={estilo} asChild>
                      <a href={statusEntregaWhatsAppUrl({ status: e.status, nome, telefone: e.telefone, rastreio })} target="_blank" rel="noopener noreferrer"><Share2 className="h-4 w-4" />Enviar status</a>
                    </Button>
                  );
                })()}
                <Button size="sm" variant="outline" className="h-10 sm:h-8" onClick={() => { setVendaId(e.venda?.id); setPendingEntrega(null); setEditorOpen(true); }}>Abrir venda</Button>
                {podeCorrigirVendaDaEntrega(e.venda, caixa?.id) && (
                  <Button size="icon" variant="ghost" className="h-10 w-10 sm:h-8 sm:w-8" title="Corrigir venda" aria-label={`Corrigir venda #${e.venda?.numero}`}
                          onClick={() => setCorrecao({ id: e.venda.id, kind: "venda", action: "editar" })}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={openNew} onOpenChange={(open) => { setOpenNew(open); if (!open) limparPedidoOrigem(); }}>
        <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
          <DialogHeader><DialogTitle>Nova entrega</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Cliente (opcional)</Label>
              <ClienteCombobox
                value={clienteId || null}
                onChange={(id) => setClienteId(id ?? "")}
                options={clientes as any[]}
                placeholder="Selecionar cliente cadastrado"
                triggerClassName="w-full"
              />
            </div>
            <div className="grid md:grid-cols-2 gap-3">
              <div><Label>Destinatário *</Label><Input value={destinatario} onChange={(e) => setDestinatario(e.target.value)} /></div>
              <div><Label>Telefone</Label><Input value={telefone} onChange={(e) => setTelefone(e.target.value)} /></div>
            </div>
            {clienteId && (enderecosCliente as any[]).length > 0 && (
              <div>
                <Label>Endereço de entrega</Label>
                <Select value={enderecoSelecionado} onValueChange={aplicarEnderecoSelecionado}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="principal">Endereço principal</SelectItem>
                    {(enderecosCliente as any[]).map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.rotulo ? `${e.rotulo} — ` : ""}{[e.logradouro, e.numero, e.bairro].filter(Boolean).join(", ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <EnderecoFields value={endereco} onChange={setEndereco} />
            <div>
              <Label>Entregador</Label>
              <Select value={entregadorId} onValueChange={setEntregadorId}>
                <SelectTrigger><SelectValue placeholder="Selecionar entregador" /></SelectTrigger>
                <SelectContent>
                  {(entregadores as any[]).length === 0 ? (
                    <div className="px-2 py-1.5 text-sm text-muted-foreground">Nenhum entregador cadastrado</div>
                  ) : (entregadores as any[]).map(itemEntregador)}
                </SelectContent>
              </Select>
            </div>
            <div><Label>Referência / observações</Label><Input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="Ex: portão azul, casa de esquina..." /></div>
            <Button onClick={criarEntrega} className="w-full">Criar e adicionar itens</Button>
          </div>
        </DialogContent>
      </Dialog>

      {correcao && <CashCorrectionDialog key={correcao.id} target={correcao} onClose={() => setCorrecao(null)} />}

      {reciboStatus && (
        <ReciboDialog vendaId={reciboStatus.vendaId} whatsapp={{ texto: reciboStatus.texto, telefone: reciboStatus.telefone }} onClose={() => setReciboStatus(null)} />
      )}

      <VendaEditor
        vendaId={vendaId}
        open={editorOpen}
        draft={caixa && pendingEntrega && !vendaId ? { tipo: "entrega", sessaoCaixaId: caixa.id, clienteId: pendingEntrega.clienteId, enderecoEntrega: pendingEntrega, taxaEntrega: pedidoOrigemTaxa, taxaConfirmada: !!pedidoOrigemId, autoCreate: !!pedidoOrigemId } : undefined}
        onVendaCreated={vincularEntrega}
        onVendaFinalizada={atribuirEntregadorAposFinalizar}
        onClose={() => { setVendaId(null); setEditorOpen(false); setPendingEntrega(null); qc.invalidateQueries({ queryKey: ["entregas"] }); }}
      />
    </div>
  );
}
