import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { consultarPreviaRastreio, consultarRastreio } from "@/lib/tracking.functions";
import {
  gpsDisponivel,
  gpsPosicaoVisivel,
  meusPedidosUrl,
  retornoAppUrl,
  origemAppPermitida,
  trackingTokenSchema,
} from "@/lib/tracking.shared";
import { supabase } from "@/integrations/supabase/client";
import { DeliveryMap } from "@/components/DeliveryMap";
import { Button } from "@/components/ui/button";
import { MapPin, Truck, CircleAlert } from "lucide-react";

const LOGO_ENTREGAS = "https://entregas.net.br/__l5e/assets-v1/c60b66ca-e738-4739-896f-0ff65b373c42/og-logo-entregas-novo.jpg";

export const Route = createFileRoute("/rastrear/$token")({
  // A prévia do link (WhatsApp) mostra a loja da entrega: nome no título e logomarca na imagem.
  loader: ({ params }) => consultarPreviaRastreio({ data: { token: params.token } }),
  head: ({ loaderData }) => {
    const titulo = loaderData ? `Acompanhe sua entrega — ${loaderData.nome}` : "Acompanhe sua entrega — Entregas.net.br";
    // Sem imagem própria, a hospedagem põe uma captura de tela da página (fica branca): sempre manda uma.
    const logo = loaderData?.logo ?? LOGO_ENTREGAS;
    const imagem = [{ property: "og:image", content: logo }, { name: "twitter:image", content: logo }];
    return { meta: [
      { title: titulo },
      { name: "description", content: "Acompanhamento temporário da entrega em tempo real." },
      { property: "og:title", content: titulo },
      { property: "og:description", content: "Veja o andamento da sua entrega." },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      ...imagem,
      { name: "robots", content: "noindex, nofollow, noarchive" },
      { name: "referrer", content: "no-referrer" },
    ] };
  },
  validateSearch: (search: Record<string, unknown>) => ({
    de: typeof search.de === "string" && origemAppPermitida(search.de) ? search.de : undefined,
    retorno: search.retorno === "/minhas-entregas" ? "/minhas-entregas" as const : undefined,
  }),
  component: RastrearEntrega,
});

function RastrearEntrega() {
  const { token } = Route.useParams();
  const { de, retorno } = Route.useSearch();
  const navigate = useNavigate();
  const consultar = useServerFn(consultarRastreio);
  const valido = trackingTokenSchema.safeParse(token).success;
  const [agora, setAgora] = useState(0);
  const [mapaFalhou, setMapaFalhou] = useState(false);
  const [tentativaMapa, setTentativaMapa] = useState(0);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["rastreio-publico", token], queryFn: () => consultar({ data: { token } }), enabled: valido, retry: false,
    refetchInterval: false,
  });
  useEffect(() => { setAgora(Date.now()); const timer = window.setInterval(() => setAgora(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!valido || !data?.ativo) return;
    const channel = supabase.channel(`rastreio:${token}`, { config: { private: true } })
      .on("broadcast", { event: "posicao" }, () => { void refetch(); }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [valido, token, data?.ativo, refetch]);
  // O link terminou: em vez de avisar, devolve o cliente direto para "Meus pedidos".
  const encerrado = !valido || data?.ativo === false;
  useEffect(() => {
    if (!encerrado) return;
    const destino = retorno ? retornoAppUrl(de, retorno) : meusPedidosUrl(de);
    if ((retorno && !de) || destino.startsWith(`${window.location.origin}/`)) navigate({ to: retorno ?? "/portal/pedidos", replace: true });
    else window.location.replace(destino);
  }, [encerrado, de, retorno, navigate]);
  // Mesmo endereço do app: volta pela navegação interna, mantendo a sessão (inclusive na prévia).
  // Equipe volta a "Minhas entregas"; cliente volta a "Meus pedidos".
  const urlVoltar = retorno ? retornoAppUrl(de, retorno) : meusPedidosUrl(de);
  const [voltarInterno, setVoltarInterno] = useState(!de);
  useEffect(() => { setVoltarInterno(!de || urlVoltar.startsWith(`${window.location.origin}/`)); }, [de, urlVoltar]);
  const disponivel = data?.ativo && !error && !mapaFalhou && gpsDisponivel(data.status ?? "", data.atualizado_em ?? null, data.latitude ?? null, data.longitude ?? null, agora);
  const posicaoVisivel = data?.ativo && !error && !mapaFalhou && gpsPosicaoVisivel(data.status ?? "", data.atualizado_em ?? null, data.latitude ?? null, data.longitude ?? null, agora);
  const destino = data?.destino_lat != null && data.destino_lng != null ? { lat: data.destino_lat, lng: data.destino_lng } : null;
  const entregador = posicaoVisivel && data?.latitude != null && data.longitude != null ? { lat: data.latitude, lng: data.longitude } : null;
  return <div className="min-h-screen bg-background text-foreground">
    <header className="border-b border-border px-5 py-5"><div className="max-w-5xl mx-auto flex items-center gap-3"><Truck className="h-8 w-8 text-primary" /><div><p className="font-bold">Entregas.net.br</p><h1 className="text-xl font-bold">Acompanhe sua entrega</h1></div></div></header>
    <main className="max-w-5xl mx-auto py-6 space-y-5">
      {isLoading && valido ? <p className="px-5 py-16 text-center">Localizando sua entrega...</p> : encerrado ?
        <p className="px-5 py-16 text-center text-muted-foreground">Voltando para seus pedidos...</p> : <>
          <div className="px-5 flex flex-wrap justify-between gap-3"><h2 className="text-lg font-bold">{data?.numero ? `Pedido #${data.numero}` : "Sua entrega"}</h2><p className={disponivel && destino ? "text-success font-semibold" : "text-warning font-semibold"}>{disponivel && destino ? "Saiu para entrega · Ao vivo" : posicaoVisivel && destino ? "Saiu para entrega · Última localização conhecida" : "Entrega não rastreavel"}</p></div>
          {posicaoVisivel && !disponivel && data?.atualizado_em && <p className="px-5 text-sm text-muted-foreground">Última atualização: {new Date(data.atualizado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}. Aguardando novo sinal de GPS.</p>}
          {data?.destino && <p className="px-5 flex gap-2 text-sm"><MapPin className="h-5 w-5 shrink-0 text-primary" />{data.destino}</p>}
          {destino && !error && !mapaFalhou ? <DeliveryMap key={`${token}:${tentativaMapa}`} entregador={entregador} destino={destino} onFailure={() => setMapaFalhou(true)} /> : <div className="h-[300px] flex flex-col items-center justify-center gap-3 bg-muted"><CircleAlert className="h-10 w-10 text-muted-foreground" /><p className="font-semibold">{mapaFalhou ? "Não foi possível carregar o mapa." : "Entrega não rastreavel"}</p>{mapaFalhou && <Button variant="outline" onClick={() => { setTentativaMapa(value => value + 1); setMapaFalhou(false); void refetch(); }}>Tentar novamente</Button>}</div>}
          {destino && <div className="px-5 flex gap-5 text-sm text-muted-foreground"><span>E · Entregador</span><span>D · Destino</span></div>}
          {error && <div className="px-5"><Button variant="outline" onClick={() => void refetch()}>Tentar novamente</Button></div>}
        </>}
      <footer className="px-5 pt-5 border-t border-border"><Button asChild variant="outline" className="min-h-12 w-full sm:w-auto">{voltarInterno ? <Link to={retorno ?? "/portal/pedidos"} replace>Voltar ao App Entregas.net.br</Link> : <a href={urlVoltar}>Voltar ao App Entregas.net.br</a>}</Button></footer>
    </main>
  </div>;
}
