import { Link } from "@tanstack/react-router";
// Conteúdo compartilhado da tela "Minhas entregas" do entregador.
// Usado pela rota da equipe (/minhas-entregas) e pelo app do cliente
// (/portal/entregas), para que o entregador acompanhe as entregas de
// dentro do app sem acessar o painel da equipe.
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { listarMinhasEntregas, listarEntregasEquipe, listarEntregasEmRotaEquipe, alterarStatusEntregador, prepararDestinoRastreio } from "@/lib/tracking.functions";
import { notificarStatusEntrega } from "@/lib/push.functions";
import { useEntregadorGpsEstado } from "@/components/EntregadorGpsProvider";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { AtivarAvisosPush } from "@/components/AtivarAvisosPush";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { appMessage } from "@/components/AppMessage";
import { BackToPortal } from "@/components/BackToPortal";
import { Truck, MapPin, Navigation, CheckCircle2, History } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { enderecoNavegacao, linkNavegacao, type DestinoEntrega } from "@/lib/navegacao-entrega";

type Props = {
  /** Mostra o botão "Voltar ao início" igual às outras telas do app do cliente. */
  mostrarVoltar?: boolean;
  /**
   * Sempre a visão do entregador (as entregas dele, de todas as lojas). É o caso de
   * /portal/entregas, destino do aviso de nova entrega: quem é equipe na loja ativa e
   * entregador em outra precisa ver ali as entregas dele, não o resumo da equipe.
   */
  soDoEntregador?: boolean;
};

function moeda(v: number) { return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }

type EntregaEquipeRow = {
  id: string; status: string; destinatario: string | null; entregue_em: string | null; created_at: string;
  entregador: { nome: string } | { nome: string }[] | null;
  venda: { numero: number; taxa_entrega: number } | { numero: number; taxa_entrega: number }[] | null;
};

export function MinhasEntregasConteudo({ mostrarVoltar = false, soDoEntregador = false }: Props = {}) {
  const { user, isMaster, isAdminOrManager, isCaixa } = useAuth(); const { depositoId } = useDepositoAtual();
  // Equipe da loja ativa (Master, Diretor, Gerente, Caixa...) vê o resumo de todas as entregas;
  // o entregador (nível entregador ou cliente na loja ativa) vê apenas as dele, de todas as lojas.
  const visaoEquipe = !soDoEntregador && (isMaster || isAdminOrManager || isCaixa);
  const listar = useServerFn(listarMinhasEntregas);
  const listarEquipe = useServerFn(listarEntregasEquipe);
  const listarEmRota = useServerFn(listarEntregasEmRotaEquipe);
  const alterar = useServerFn(alterarStatusEntregador);
  const avisar = useServerFn(notificarStatusEntrega);
  const preparar = useServerFn(prepararDestinoRastreio);
  const qc = useQueryClient();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aba, setAba] = useState("ativas");
  const [destinoNavegacao, setDestinoNavegacao] = useState<DestinoEntrega | null>(null);
  const { data = [], isLoading, error } = useQuery({ queryKey: ["minhas-entregas", user?.id, "ativas"], queryFn: () => listar({ data: { historico: false } }), enabled: !!user && !visaoEquipe, refetchInterval: false });
  const historico = useQuery({ queryKey: ["minhas-entregas", user?.id, "historico"], queryFn: () => listar({ data: { historico: true } }), enabled: !!user && !visaoEquipe && aba === "historico" });
  const equipe = useQuery({ queryKey: ["entregas-equipe", depositoId], queryFn: () => depositoId ? listarEquipe({ data: { depositoId } }) : Promise.resolve([]), enabled: !!user && !!depositoId && visaoEquipe, refetchInterval: false });
  const emRota = useQuery({ queryKey: ["entregas-em-rota-equipe", depositoId], queryFn: () => depositoId ? listarEmRota({ data: { depositoId } }) : Promise.resolve([]), enabled: !!user && !!depositoId && visaoEquipe, refetchInterval: false });
  // Visão da equipe: entregas concluídas agrupadas por entregador e por dia,
  // com a quantidade e o total de taxas de cada dia e de cada entregador.
  const entregadoresEquipe = useMemo(() => {
    if (!visaoEquipe) return [];
    const porEntregador = new Map<string, { nome: string; dias: Map<string, { dataLabel: string; entregas: EntregaEquipeRow[]; taxas: number }> }>();
    for (const e of equipe.data ?? []) {
      const entregador = Array.isArray(e.entregador) ? e.entregador[0] : e.entregador;
      const nome = entregador?.nome ?? "Entregador não identificado";
      const venda = Array.isArray(e.venda) ? e.venda[0] : e.venda;
      const taxa = Number(venda?.taxa_entrega ?? 0);
      const quando = e.entregue_em ? new Date(e.entregue_em) : null;
      const chave = quando ? quando.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) : "sem-data";
      const rotulo = quando ? quando.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }) : "Data não informada";
      const grupo = porEntregador.get(nome) ?? { nome, dias: new Map() };
      const dia = grupo.dias.get(chave) ?? { dataLabel: rotulo, entregas: [], taxas: 0 };
      dia.entregas.push(e); dia.taxas += taxa;
      grupo.dias.set(chave, dia);
      porEntregador.set(nome, grupo);
    }
    return [...porEntregador.values()].map(g => {
      const dias = [...g.dias.values()];
      return { ...g, dias, totalEntregas: dias.reduce((s, d) => s + d.entregas.length, 0), totalTaxas: dias.reduce((s, d) => s + d.taxas, 0) };
    }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [visaoEquipe, equipe.data]);
  const vendoHistorico = aba === "historico";
  const entregasVisiveis = vendoHistorico ? historico.data ?? [] : data;
  const carregando = vendoHistorico ? historico.isLoading : isLoading;
  // Histórico agrupado por dia (fuso de São Paulo), com o total de cada dia.
  const diasHistorico = useMemo(() => {
    if (!vendoHistorico) return [];
    const mapa = new Map<string, { dataLabel: string; entregas: typeof entregasVisiveis }>();
    for (const e of entregasVisiveis) {
      const quando = e.entregue_em ? new Date(e.entregue_em) : null;
      const chave = quando ? quando.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }) : "sem-data";
      const rotulo = quando ? quando.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }) : "Data não informada";
      const dia = mapa.get(chave) ?? { dataLabel: rotulo, entregas: [] };
      dia.entregas.push(e);
      mapa.set(chave, dia);
    }
    return [...mapa.values()];
  }, [vendoHistorico, entregasVisiveis]);
  const erroLista = vendoHistorico ? historico.error : error;
  const gps = useEntregadorGpsEstado();
  async function mudar(entregaId: string, status: "em_rota" | "entregue") {
    setOcupado(entregaId);
    try {
      await alterar({ data: { entregaId, status } });
      await qc.invalidateQueries({ queryKey: ["minhas-entregas"] });
      void qc.invalidateQueries({ queryKey: ["entregas"] });
      avisar({ data: { entregaId } }).catch(() => appMessage.info("O status foi atualizado, mas não foi possível enviar o aviso ao cliente."));
      if (status === "em_rota") {
        const entrega = data.find(e => e.id === entregaId);
        if (entrega) setDestinoNavegacao(entrega);
        preparar({ data: { entregaId } }).catch(() => appMessage.info("Não foi possível localizar o destino no mapa. A entrega continuará normalmente."));
      }
      else appMessage.success("Seu pedido foi entregue. Rastreamento encerrado.");
    } catch (e) { appMessage.error(e instanceof Error ? e.message : "Não foi possível alterar a entrega."); }
    finally { setOcupado(null); }
  }
  function cartao(e: (typeof entregasVisiveis)[number]) {
    const venda = Array.isArray(e.venda) ? e.venda[0] : e.venda;
    return <article key={e.id} className="rounded-lg border bg-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-lg">Pedido #{venda?.numero}{e.deposito_nome && <span className="font-normal text-muted-foreground"> — {e.deposito_nome}</span>}</h3><Badge variant="outline">{vendoHistorico ? "Entregue" : e.aceite === "pendente" ? "Aguardando sua resposta" : e.status === "em_rota" ? "Saiu para entrega" : "Aguardando saída"}</Badge></div>
      {vendoHistorico && e.entregue_em && <p className="text-sm text-muted-foreground">Entregue às {new Date(e.entregue_em).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>}
      <p className="font-medium">{e.destinatario}</p><p className="text-sm flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-primary" />{[e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.uf].filter(Boolean).join(", ")}</p>
      {e.referencia && <p className="text-sm text-muted-foreground">{e.referencia}</p>}
      {e.telefone && <p className="text-sm">Telefone: {e.telefone}</p>}
      {!vendoHistorico && <Button className="w-full min-h-12" disabled={ocupado !== null || e.aceite === "pendente"} onClick={() => mudar(e.id, e.status === "em_rota" ? "entregue" : "em_rota")}>
        {e.status === "em_rota" ? <CheckCircle2 className="h-5 w-5" /> : <Navigation className="h-5 w-5" />}{ocupado === e.id ? "Atualizando..." : e.status === "em_rota" ? "Pedido Entregue" : "Iniciar entrega"}
      </Button>}
      {!vendoHistorico && e.status === "em_rota" && <Button variant="outline" className="w-full min-h-12" onClick={() => setDestinoNavegacao(e)}><Navigation />Navegar até a entrega</Button>}
    </article>;
  }
  if (visaoEquipe) return <div className="max-w-3xl mx-auto space-y-5">
    <header><p className="text-sm text-primary font-semibold">Entregas.net.br</p><h1 className="text-2xl font-bold flex items-center gap-2"><Truck />Minhas entregas</h1></header>
    {(emRota.data?.length ?? 0) > 0 && <section className="space-y-2 rounded-lg border border-primary bg-card p-4">
      <h2 className="text-lg font-bold flex items-center gap-2"><Truck className="h-5 w-5 text-primary" />Entregas em andamento</h2>
      <p className="text-sm text-muted-foreground">Clique no nome do entregador para ver a localização dele no mapa.</p>
      <ul className="space-y-2">
        {(emRota.data ?? []).map(e => <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          {e.token
            ? <Link to="/rastrear/$token" params={{ token: e.token }} search={{ de: undefined, retorno: "/minhas-entregas" }} className="font-bold text-primary underline flex items-center gap-1"><MapPin className="h-4 w-4" />{e.entregador}</Link>
            : <span className="font-bold">{e.entregador} <span className="font-normal text-muted-foreground">(localização indisponível)</span></span>}
          <span>Pedido #{e.numero} — {e.destinatario}</span>
        </li>)}
      </ul>
    </section>}
    {equipe.isLoading && <p>Carregando entregas...</p>}
    {equipe.error && <p role="alert" className="text-destructive">Não foi possível carregar as entregas da equipe.</p>}
    {!equipe.isLoading && !equipe.error && entregadoresEquipe.length === 0 && <div className="py-12 text-center text-muted-foreground"><Truck className="h-10 w-10 mx-auto mb-3" /><p>Nenhuma entrega realizada neste estabelecimento.</p></div>}
    {entregadoresEquipe.map(g => (
      <section key={g.nome} className="space-y-3 rounded-lg border bg-card p-4">
        <h2 className="text-lg font-bold flex items-center gap-2"><Navigation className="h-5 w-5 text-primary" />{g.nome}</h2>
        {g.dias.map(dia => (
          <div key={dia.dataLabel} className="space-y-2">
            <h3 className="text-sm font-bold uppercase tracking-wide text-primary border-b border-border pb-1">{dia.dataLabel}</h3>
            <ul className="space-y-1">
              {dia.entregas.map(e => {
                const venda = Array.isArray(e.venda) ? e.venda[0] : e.venda;
                return <li key={e.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>Pedido #{venda?.numero} — {e.destinatario}</span>
                  <span className="font-medium">{moeda(Number(venda?.taxa_entrega ?? 0))}</span>
                </li>;
              })}
            </ul>
            <p className="text-right text-sm font-bold border-t border-dashed border-border pt-1">
              Total do dia: {dia.entregas.length} {dia.entregas.length === 1 ? "entrega" : "entregas"} — Taxas: {moeda(dia.taxas)}
            </p>
          </div>
        ))}
        <p className="text-right font-bold border-t border-border pt-2">
          Total de {g.nome}: {g.totalEntregas} {g.totalEntregas === 1 ? "entrega" : "entregas"} — Taxas: {moeda(g.totalTaxas)}
        </p>
      </section>
    ))}
  </div>;
  return <div className="max-w-3xl mx-auto space-y-5">
    <header><p className="text-sm text-primary font-semibold">Entregas.net.br</p><h1 className="text-2xl font-bold flex items-center gap-2"><Truck />Minhas entregas</h1></header>
    {mostrarVoltar && <BackToPortal />}
    <AtivarAvisosPush entregador />
    {data.some(e => e.status === "em_rota") && <div className="border-l-4 border-primary pl-4 space-y-1"><p className={gps === "Localização compartilhada" ? "text-success font-semibold" : "text-warning font-semibold"}>{gps}</p><p className="text-sm text-muted-foreground">Mantenha esta tela aberta e permita a localização durante a entrega. Não bloqueie o celular.</p></div>}
    <Tabs value={aba} onValueChange={setAba}>
      <TabsList className="grid grid-cols-2 w-full h-12">
        <TabsTrigger value="ativas" className="gap-2 h-full"><Truck className="h-4 w-4" />Em andamento</TabsTrigger>
        <TabsTrigger value="historico" className="gap-2 h-full"><History className="h-4 w-4" />Histórico</TabsTrigger>
      </TabsList>
    </Tabs>
    {carregando && <p>Carregando entregas...</p>}
    {erroLista && <p role="alert" className="text-destructive">Não foi possível carregar suas entregas.</p>}
    {!carregando && !erroLista && entregasVisiveis.length === 0 && <div className="py-12 text-center text-muted-foreground"><Truck className="h-10 w-10 mx-auto mb-3" /><p>{vendoHistorico ? "Nenhuma entrega realizada neste estabelecimento." : "Nenhuma entrega em andamento neste estabelecimento."}</p></div>}
    {vendoHistorico ? diasHistorico.map(dia => (
      <section key={dia.dataLabel} className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-primary border-b border-border pb-2">{dia.dataLabel}</h2>
        {dia.entregas.map(e => cartao(e))}
        <p className="text-right text-sm font-bold border-t border-dashed border-border pt-2">Total do dia: {dia.entregas.length} {dia.entregas.length === 1 ? "entrega" : "entregas"}</p>
      </section>
    )) : <div className="space-y-3">{entregasVisiveis.map(e => cartao(e))}</div>}
    <Dialog open={destinoNavegacao !== null} onOpenChange={open => { if (!open) setDestinoNavegacao(null); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Navegar até a entrega</DialogTitle>
          <DialogDescription>{destinoNavegacao ? enderecoNavegacao(destinoNavegacao) || "Endereço de destino não informado." : ""}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {(["google", "waze"] as const).map(app => {
            const href = destinoNavegacao ? linkNavegacao(app, destinoNavegacao) : null;
            return href ? <Button key={app} asChild variant={app === "google" ? "default" : "outline"} className="min-h-14 text-base">
              {/* Abrir navegação não desmonta o portal; o navegador pode suspender
                  o GPS em segundo plano. A última posição permanece no mapa. */}
              <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" onClick={() => setDestinoNavegacao(null)}><Navigation />{app === "google" ? "Google Maps" : "Waze"}</a>
            </Button> : null;
          })}
          <Button variant="ghost" onClick={() => setDestinoNavegacao(null)}>Agora não</Button>
        </div>
      </DialogContent>
    </Dialog>
  </div>;
}
