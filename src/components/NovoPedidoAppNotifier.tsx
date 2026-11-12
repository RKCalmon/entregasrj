import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "@tanstack/react-router";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ShoppingCart, Truck } from "lucide-react";

interface Pedido {
  id: string;
  cliente_nome: string;
  cliente_telefone: string | null;
  cliente_logradouro: string | null;
  cliente_numero: string | null;
  cliente_bairro: string | null;
  cliente_cidade: string | null;
  cliente_uf: string | null;
  cliente_ponto_referencia: string | null;
  total: number;
  forma_pagamento: string | null;
  troco_para: number | null;
  itens: Array<{ descricao: string; unidade: string; quantidade: number; preco: number }>;
}

const DISMISSED_KEY = "novo-pedido-app-dismissed";
function readDismissed(): string[] {
  try { return JSON.parse(localStorage.getItem(DISMISSED_KEY) || "[]"); } catch { return []; }
}
function markDismissed(id: string) {
  const list = readDismissed();
  if (!list.includes(id)) list.push(id);
  // mantém apenas os últimos 500
  localStorage.setItem(DISMISSED_KEY, JSON.stringify(list.slice(-500)));
}

const fmt = (n: number) =>
  Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function useBeep(active: boolean) {
  const ctxRef = useRef<AudioContext | null>(null);
  const intervalRef = useRef<number | null>(null);
  useEffect(() => {
    if (!active) return;
    const AC = (window.AudioContext || (window as any).webkitAudioContext) as
      | typeof AudioContext
      | undefined;
    if (!AC) return;
    const ctx = new AC();
    ctxRef.current = ctx;
    const play = () => {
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
    play();
    intervalRef.current = window.setInterval(play, 1200);
    return () => {
      if (intervalRef.current) window.clearInterval(intervalRef.current);
      ctx.close().catch(() => {});
      ctxRef.current = null;
    };
  }, [active]);
}

export function NovoPedidoAppNotifier() {
  const navigate = useNavigate();
  const [current, setCurrent] = useState<Pedido | null>(null);
  const [queue, setQueue] = useState<Pedido[]>([]);
  // O aviso só aparece para o estabelecimento que recebeu o pedido.
  const { depositoId } = useDepositoAtual();

  useEffect(() => {
    if (!depositoId) return;
    const depId = depositoId;
    let stop = false;
    async function poll() {
      const { data } = await supabase
        .from("pedidos_app")
        .select("*")
        .eq("status", "pendente")
        .eq("deposito_id", depId)
        .order("created_at", { ascending: true });
      if (stop || !data) return;
      const dismissed = new Set(readDismissed());
      setQueue((q) => {
        const seen = new Set([...q.map((n) => n.id), current?.id, ...dismissed].filter(Boolean));
        const novos = (data as any[]).filter((n) => !seen.has(n.id)) as Pedido[];
        return [...q, ...novos];
      });
    }
    poll();
    // Tempo real: novo pedido dispara o aviso imediatamente.
    const channel = supabase
      .channel(`rt-pedidos-app-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "pedidos_app" }, () => { poll(); })
      .subscribe();
    const id: ReturnType<typeof setInterval> | undefined = undefined; // atualização automática desligada durante o desenvolvimento // fallback caso o tempo real caia
    return () => {
      stop = true;
      clearInterval(id);
      supabase.removeChannel(channel);
    };
  }, [current?.id, depositoId]);

  useEffect(() => {
    if (!current && queue.length > 0) {
      setCurrent(queue[0]);
      setQueue((q) => q.slice(1));
    }
  }, [current, queue]);

  useBeep(!!current);

  async function dismiss() {
    if (!current) return;
    markDismissed(current.id);
    setCurrent(null);
  }

  async function novaEntrega() {
    if (!current) return;
    const id = current.id;
    markDismissed(id);
    setCurrent(null);
    navigate({ to: "/entregas", search: { pedido: id } as any });
  }

  const endereco = current
    ? [
        [current.cliente_logradouro, current.cliente_numero].filter(Boolean).join(", "),
        current.cliente_bairro,
        [current.cliente_cidade, current.cliente_uf].filter(Boolean).join("/"),
      ]
        .filter((s) => s && String(s).trim())
        .join(" · ")
    : "";

  return (
    <AlertDialog open={!!current}>
      <AlertDialogContent
        className="max-w-lg"
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-primary" />
            Novo pedido pelo App
          </AlertDialogTitle>
        </AlertDialogHeader>

        {current && (
          <div className="space-y-2 text-sm">
            <div>
              <p className="font-semibold text-base">{current.cliente_nome}</p>
              {current.cliente_telefone && (
                <p className="text-muted-foreground">Tel: {current.cliente_telefone}</p>
              )}
              {endereco && <p className="text-muted-foreground">{endereco}</p>}
              {current.cliente_ponto_referencia && (
                <p className="text-muted-foreground">
                  Ref.: {current.cliente_ponto_referencia}
                </p>
              )}
            </div>

            <div className="border rounded-md divide-y max-h-56 overflow-auto">
              {current.itens.map((it, i) => (
                <div key={i} className="p-2 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium truncate">{it.descricao}</p>
                    {(it as any).sem_gelo && <p className="text-xs font-semibold text-primary">(sem gelo)</p>}
                    <p className="text-xs text-muted-foreground">
                      {it.quantidade} {it.unidade} × {fmt(it.preco)}
                    </p>
                  </div>
                  <span className="text-sm font-semibold">
                    {fmt(it.preco * it.quantidade)}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t pt-2">
              <span className="text-muted-foreground">Total do pedido</span>
              <span className="text-lg font-bold">{fmt(current.total)}</span>
            </div>
            <div className="rounded-md bg-muted/50 p-2 text-sm">
              <p>
                <span className="text-muted-foreground">Forma de pagamento:</span>{" "}
                <strong className="uppercase">{current.forma_pagamento ?? "—"}</strong>
              </p>
              {current.forma_pagamento === "dinheiro" && (
                <p>
                  <span className="text-muted-foreground">Troco para:</span>{" "}
                  <strong>
                    {Number(current.troco_para ?? 0) > 0
                      ? `${fmt(Number(current.troco_para))} (levar ${fmt(Math.max(0, Number(current.troco_para) - Number(current.total)))} de troco)`
                      : "Não precisa de troco"}
                  </strong>
                </p>
              )}
            </div>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel onClick={dismiss}>Fechar</AlertDialogCancel>
          <AlertDialogAction onClick={novaEntrega}>
            <Truck className="h-4 w-4 mr-2" />
            Nova entrega
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
