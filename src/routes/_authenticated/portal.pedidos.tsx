import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { buscarClienteDoUsuario } from "@/lib/meu-cliente";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Truck } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { BackToPortal } from "@/components/BackToPortal";
import { TrackingButton } from "@/components/TrackingButton";
import { pedidosDoHistorico, totalExibidoPedido } from "@/lib/meus-pedidos";
import { linhasDoItemPedido } from "@/lib/pedidos-app-pendentes";
import { useRealtimeRefresh } from "@/hooks/useRealtimeRefresh";
import { pedidoAppSemVendaVisivel } from "@/lib/pedido-app-visibilidade";

export const Route = createFileRoute("/_authenticated/portal/pedidos")({
  head: () => ({ meta: [
    { title: "Meus pedidos — Entregas.net.br" },
    { name: "description", content: "Acompanhe seus pedidos e o andamento das entregas no Entregas.net.br." },
    { property: "og:title", content: "Meus pedidos — Entregas.net.br" },
    { property: "og:description", content: "Consulte seus pedidos e as atualizações de entrega." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: MeusPedidos,
});

const fmt = (n: number) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const ENTREGA_LABEL: Record<string, string> = {
  pendente: "Pendente",
  recebido: "Pedido recebido",
  preparando: "Pedido sendo preparado",
  em_rota: "Saiu para entrega",
  entregue: "Seu pedido foi entregue",
  cancelada: "Pedido cancelado",
};
const ENTREGA_COLOR: Record<string, string> = {
  pendente: "bg-blue-600 text-white hover:bg-blue-600",
  recebido: "bg-sky-500 text-white hover:bg-sky-500",
  preparando: "bg-orange-500 text-white hover:bg-orange-500",
  em_rota: "bg-yellow-400 text-black hover:bg-yellow-400",
  entregue: "bg-green-600 text-white hover:bg-green-600",
  cancelada: "bg-red-600 text-white hover:bg-red-600",
};

const STATUS_KEY = "portal-status-entrega-avisados";

function textoAviso(a: { numero: number; entregador: string; status: string }) {
  switch (a.status) {
    case "recebido": return `Seu pedido #${a.numero} foi recebido.`;
    case "preparando": return `Seu pedido #${a.numero} está sendo preparado.`;
    case "em_rota": return `Seu pedido #${a.numero} saiu para a entrega e será entregue por ${a.entregador}.`;
    case "entregue": return `Seu pedido #${a.numero} foi entregue. Obrigado!`;
    case "cancelada": return `Seu pedido #${a.numero} foi cancelado.`;
    default: return `O status do seu pedido #${a.numero} foi atualizado.`;
  }
}

function useBeep(active: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);
  const intervalRef = useRef<number | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (!active) return;
    const AC = (window.AudioContext || (window as any).webkitAudioContext) as
      | typeof AudioContext
      | undefined;
    let stopped = false;
    const play = (ctx: AudioContext) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
    };
    // Fallback WAV data-uri beep (loops) — funciona sem AudioContext resumido
    const startFallback = () => {
      if (audioElRef.current) return;
      // Sine 880Hz, ~0.4s, 8kHz mono PCM WAV (base64)
      const el = new Audio(
        "data:audio/wav;base64,UklGRlwGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YTgGAACAvvL/vkAAP/L+QIC+8v++QAA/8v5AgL7y/75AAD/y/kCAvvL/vkAAP/L+QIC+8v++QAA/8v5AgL7y/75AAD/y/kCAvvL/vkAAP/L+QIC+8v++QAA/8v5AgL7y/75AAD/y/kCAvvL/vkAAP/L+QIC+8v++QAA/8v5AgL7y/75AAD/y/kCAvvL/vkAAP/L+QIC+8v++QAA/8v5AgL7y/75AAD/y/kCAvvL/vkAAP/L+QIC+8v++QAA/8v5AgL7y/75AAD/y/kCAvvL/vkAAP/L+QIC+8v++QAA/8v5AgL7y/75AAD/y/kCAvvL/vkAAP/L+QIC+8v++QAA/8v5AgL7y/75AAD/y/kCAvvL/vkAAP/L+QIC+8v++QAA/8v5AgL7y/75AAD/y/kCAvvL/vkAAP/L+QIC+8v++QAA/8v5AgL7y/75AAD/y/kA=",
      );
      el.loop = true;
      el.volume = 1;
      el.play().catch(() => {});
      audioElRef.current = el;
    };
    const startCtx = async () => {
      if (!AC) { startFallback(); return; }
      try {
        const ctx = new AC();
        ctxRef.current = ctx;
        if (ctx.state === "suspended") await ctx.resume();
        if (stopped) { ctx.close().catch(() => {}); return; }
        play(ctx);
        intervalRef.current = window.setInterval(() => play(ctx), 1200);
      } catch {
        startFallback();
      }
    };
    startCtx();
    // Se o usuário tocar em qualquer lugar, tenta destravar áudio
    const unlock = () => {
      if (ctxRef.current && ctxRef.current.state === "suspended") {
        ctxRef.current.resume().catch(() => {});
      }
      if (!audioElRef.current) startFallback();
    };
    window.addEventListener("click", unlock, { once: true });
    window.addEventListener("touchstart", unlock, { once: true });
    return () => {
      stopped = true;
      window.removeEventListener("click", unlock);
      window.removeEventListener("touchstart", unlock);
      if (intervalRef.current) window.clearInterval(intervalRef.current);
      if (audioElRef.current) { audioElRef.current.pause(); audioElRef.current = null; }
      if (ctxRef.current) { ctxRef.current.close().catch(() => {}); ctxRef.current = null; }
    };
  }, [active]);
}

function MeusPedidos() {
  const { user } = useAuth();
  const { depositoId } = useDepositoAtual();
  const [saiuAviso, setSaiuAviso] = useState<{ numero: number; entregador: string; status: string; entregaId: string } | null>(null);

  const { data: pedidos = [], isLoading, error: pedidosError } = useQuery({
    queryKey: ["meus-pedidos", user?.id, depositoId],
    enabled: !!user?.id && !!depositoId,
    queryFn: async () => {
      if (!user || !depositoId) return [];
      // Compras do cliente na loja ativa (inclusive abertas), com o primeiro nome do entregador,
      // pela função do banco: o cliente não lê funcionarios.
      // TODO(tipos do Lovable): cliente_historico (0051) entra nos tipos gerados na regeneração.
      const rpc = supabase as unknown as { rpc: (fn: "cliente_historico") => PromiseLike<{ data: unknown; error: Error | null }> };
      const { data, error } = await rpc.rpc("cliente_historico");
      if (error) throw error;
      return pedidosDoHistorico(data);
    },
  });

  const { data: pedidosApp = [], isLoading: appLoading, error: appError } = useQuery({
    queryKey: ["meus-pedidos-app", user?.id, depositoId],
    enabled: !!user?.id && !!depositoId,
    queryFn: async () => {
      if (!user || !depositoId) return [];
      const cli = await buscarClienteDoUsuario(user.id, user.email, "id", depositoId);
      if (!cli?.id) return [];
      const { data, error } = await supabase
        .from("pedidos_app")
        .select("id, created_at, total, taxa_entrega, forma_pagamento, troco_para, status, itens, venda_id")
        .eq("cliente_id", cli.id)
        .eq("deposito_id", depositoId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  useRealtimeRefresh(["entregas", "pedidos_app", "vendas", "venda_itens"], [
    ["meus-pedidos", user?.id, depositoId],
    ["meus-pedidos-app", user?.id, depositoId],
  ]);

  // Detecta qualquer alteração de status da entrega e avisa com som
  useEffect(() => {
    if (!Array.isArray(pedidos) || pedidos.length === 0) return;
    let mapa: Record<string, string> = {};
    try {
      mapa = JSON.parse(localStorage.getItem(STATUS_KEY) || "{}");
    } catch {
      mapa = {};
    }
    let aviso: { numero: number; entregador: string; status: string; entregaId: string } | null = null;
    for (const p of pedidos as any[]) {
      const entrega = Array.isArray(p.entrega) ? p.entrega[0] : p.entrega;
      if (!entrega?.status) continue;
      const anterior = mapa[p.id];
      if (anterior === entrega.status) continue;
      mapa[p.id] = entrega.status;
      if (entrega.status === "pendente") continue;
      if (!aviso) {
        const entregadorNome =
          (Array.isArray(entrega.entregador) ? entrega.entregador[0]?.nome : entrega.entregador?.nome) ||
          "nosso entregador";
        aviso = { numero: p.numero, entregador: entregadorNome, status: entrega.status, entregaId: entrega.id };
      }
    }
    localStorage.setItem(STATUS_KEY, JSON.stringify(mapa));
    if (aviso) {
      setSaiuAviso(aviso);
      const texto = textoAviso(aviso);
      try { navigator.vibrate?.([400, 200, 400, 200, 400]); } catch {}
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        const opts: NotificationOptions = { body: texto, icon: "/favicon.png", tag: `pedido-${aviso.numero}` };
        navigator.serviceWorker?.getRegistration?.()
          .then((reg) => { if (reg) return reg.showNotification(ENTREGA_LABEL[aviso.status] ?? "Pedido", opts); new Notification(ENTREGA_LABEL[aviso.status] ?? "Pedido", opts); })
          .catch(() => { try { new Notification(ENTREGA_LABEL[aviso.status] ?? "Pedido", opts); } catch {} });
      }
    }
  }, [pedidos]);

  useBeep(!!saiuAviso);

  const pedidosAppPendentes = pedidosApp.filter(pa => pedidoAppSemVendaVisivel(pa, pedidos));

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Meus pedidos</h1>
      <BackToPortal />
      {(isLoading || appLoading) && <p className="text-sm text-muted-foreground">Carregando...</p>}
      {(pedidosError || appError) && <p role="alert" className="text-sm text-destructive">Não foi possível carregar seus pedidos. Tente novamente em instantes.</p>}
      {!isLoading && !appLoading && !pedidosError && !appError && pedidos.length === 0 && pedidosAppPendentes.length === 0 && (
        <p className="text-sm text-muted-foreground">Você ainda não tem pedidos.</p>
      )}
      <div className="space-y-2">
        {/* Pedidos enviados pelo app ainda aguardando o estabelecimento */}
        {pedidosAppPendentes.map((p: any) => (
          <Card key={`app-${p.id}`}>
            <CardContent className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">Pedido enviado pelo app</p>
                  <p className="text-xs text-muted-foreground">
                    {format(new Date(p.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Badge variant="outline">{p.status === "pendente" ? "Aguardando confirmação" : p.status === "cancelado" || p.status === "cancelada" ? "Pedido cancelado" : "Pedido recebido"}</Badge>
                  <span className="font-bold">{fmt(Number(p.total))}</span>
                </div>
              </div>
              <div className="text-xs text-muted-foreground">
                {String(p.forma_pagamento ?? "—").toUpperCase()}
                {p.forma_pagamento === "dinheiro" && (
                  <> · Troco para <strong>{fmt(Number(p.troco_para || 0))}</strong></>
                )}
                {Number(p.taxa_entrega || 0) > 0 && <> · Taxa: {fmt(Number(p.taxa_entrega))}</>}
              </div>
              <ul className="text-sm border-t pt-2 space-y-0.5">
                {(p.itens ?? []).map((i: any, idx: number) => (
                  <li key={idx}>
                    <div className="flex justify-between gap-2">
                      <span className="min-w-0 break-words">{Number(i.quantidade)}x {i.descricao ?? "—"}</span>
                      <span className="shrink-0 whitespace-nowrap text-muted-foreground">{fmt(Number(i.quantidade) * Number(i.preco))}</span>
                    </div>
                    <LinhasEscolhas linhas={linhasDoItemPedido(i)} />
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
        {(pedidos as any[]).map((p) => {
          const data = p.finalizada_em ?? p.created_at;
          const entregaStatus: string | undefined = Array.isArray(p.entrega)
            ? p.entrega[0]?.status
            : p.entrega?.status;
          return (
            <Card key={p.id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">Pedido #{p.numero}</p>
                    <p className="text-xs text-muted-foreground">
                      {data ? format(new Date(data), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR }) : ""}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {(!entregaStatus || entregaStatus === "pendente") && (
                      <Badge className={p.status === "finalizada" ? "bg-sky-500 text-white hover:bg-sky-500" : ""} variant={p.status === "finalizada" ? "default" : "secondary"}>
                        {p.status === "finalizada" ? "Pedido enviado" : p.status}
                      </Badge>
                    )}
                    <span className="font-bold">{fmt(totalExibidoPedido(p))}</span>
                  </div>
                </div>
                {entregaStatus && entregaStatus !== "pendente" && (
                  <div>
                    <Badge className={ENTREGA_COLOR[entregaStatus] ?? ""}>
                      {ENTREGA_LABEL[entregaStatus] ?? entregaStatus}
                    </Badge>
                  </div>
                )}
                {entregaStatus === "em_rota" && <TrackingButton entregaId={(Array.isArray(p.entrega) ? p.entrega[0] : p.entrega).id} />}
                <div className="text-xs text-muted-foreground capitalize">
                  {p.tipo} · {String(p.forma_pagamento ?? "—").toUpperCase()}
                </div>
                <ul className="text-sm border-t pt-2 space-y-0.5">
                  {(p.itens ?? []).map((i: any, idx: number) => (
                    <li key={idx}>
                      <div className="flex justify-between gap-2">
                        <span className="min-w-0 break-words">{Number(i.quantidade)}x {i.produto?.descricao ?? "—"}</span>
                        <span className="shrink-0 whitespace-nowrap text-muted-foreground">{fmt(Number(i.quantidade) * Number(i.preco_unitario))}</span>
                      </div>
                      <LinhasEscolhas linhas={i.linhas ?? []} />
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <AlertDialog open={!!saiuAviso}>
        <AlertDialogContent
          className="max-w-sm"
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Truck className="h-5 w-5 text-primary" />
              {saiuAviso ? ENTREGA_LABEL[saiuAviso.status] ?? "Pedido atualizado" : ""}
            </AlertDialogTitle>
          </AlertDialogHeader>
          {saiuAviso && (
            <p className="text-sm">{textoAviso(saiuAviso)}</p>
          )}
          {saiuAviso?.status === "em_rota" && <TrackingButton entregaId={saiuAviso.entregaId} />}
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setSaiuAviso(null)}>Ok</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** As escolhas e a observação do item, recuadas e em texto menor, abaixo dele. */
function LinhasEscolhas({ linhas }: { linhas: string[] }) {
  if (linhas.length === 0) return null;
  return <ul className="pl-4 text-xs text-muted-foreground">{linhas.map((l, n) => <li key={n}>{l}</li>)}</ul>;
}
