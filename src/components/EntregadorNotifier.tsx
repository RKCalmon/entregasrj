import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listarMinhasEntregas, responderEntregaEntregador, verPedidoEntregador } from "@/lib/tracking.functions";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { useAnunciarEntregadorOnline } from "@/hooks/useEntregadoresOnline";
import { supabase } from "@/integrations/supabase/client";
import { appMessage } from "@/components/AppMessage";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Truck, MapPin } from "lucide-react";

const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** No app do entregador: marca-o como online e pergunta se aceita cada entrega
 * para a qual foi selecionado (SIM / NÃO / VER PEDIDO). */
export function EntregadorNotifier() {
  const { user, isEntregador } = useAuth();
  const { depositoId } = useDepositoAtual();
  const qc = useQueryClient();
  const listar = useServerFn(listarMinhasEntregas);
  const responder = useServerFn(responderEntregaEntregador);
  const verPedido = useServerFn(verPedidoEntregador);
  const habilitado = isEntregador && !!user && !!depositoId;

  const { data: meusIds = [] } = useQuery({
    queryKey: ["meus-funcionario-ids", user?.id, depositoId],
    enabled: habilitado,
    queryFn: async () => {
      const { data } = await supabase.from("funcionarios").select("id").eq("user_id", user!.id).eq("deposito_id", depositoId!).eq("ativo", true);
      return (data ?? []).map(f => f.id);
    },
  });
  useAnunciarEntregadorOnline(habilitado ? depositoId : null, meusIds);

  const { data = [] } = useQuery({ queryKey: ["minhas-entregas", user?.id, depositoId, "ativas"], queryFn: () => depositoId ? listar({ data: { depositoId, historico: false } }) : Promise.resolve([]), enabled: habilitado, refetchInterval: 15_000 });
  const pendente = data.find(e => e.aceite === "pendente") ?? null;
  const [mostrarPedido, setMostrarPedido] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { setMostrarPedido(false); }, [pendente?.id]);

  const pedido = useQuery({
    queryKey: ["ver-pedido-entregador", pendente?.id],
    enabled: !!pendente && mostrarPedido,
    queryFn: () => verPedido({ data: { entregaId: pendente!.id } }),
  });

  useEffect(() => {
    if (!pendente) return;
    let audio: AudioContext | null = null;
    const som = () => {
      try {
        audio ??= new AudioContext();
        void audio.resume();
        const osc = audio.createOscillator(); const gain = audio.createGain();
        osc.frequency.value = 880; gain.gain.value = 0.15;
        osc.connect(gain).connect(audio.destination); osc.start(); osc.stop(audio.currentTime + 0.25);
        navigator.vibrate?.([300, 150, 300]);
      } catch { /* browser may block sound before first gesture */ }
    };
    som(); const timer = window.setInterval(som, 1800);
    window.addEventListener("pointerdown", som, { once: true });
    return () => { clearInterval(timer); window.removeEventListener("pointerdown", som); void audio?.close(); };
  }, [pendente?.id]);

  async function responderEntrega(aceita: boolean) {
    if (!pendente) return;
    setOcupado(true);
    try {
      await responder({ data: { entregaId: pendente.id, aceita } });
      await qc.invalidateQueries({ queryKey: ["minhas-entregas"] });
    } catch (e) {
      appMessage.error(e instanceof Error ? e.message : "Não foi possível responder à entrega.");
      await qc.invalidateQueries({ queryKey: ["minhas-entregas"] });
    } finally { setOcupado(false); }
  }

  const venda = pendente ? (Array.isArray(pendente.venda) ? pendente.venda[0] : pendente.venda) : null;
  return <Dialog open={!!pendente} onOpenChange={() => { /* precisa responder */ }}>
    <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto" onInteractOutside={e => e.preventDefault()} onEscapeKeyDown={e => e.preventDefault()}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Truck className="h-5 w-5 text-primary" />Nova entrega para você</DialogTitle>
        <DialogDescription>Você foi selecionado para a entrega do pedido #{venda?.numero ?? ""}. Aceita fazer esta entrega?</DialogDescription>
      </DialogHeader>
      {pendente && <div className="text-sm space-y-1">
        <p className="font-medium">{pendente.destinatario}</p>
        <p className="flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-primary" />{[pendente.logradouro, pendente.numero, pendente.complemento, pendente.bairro, pendente.cidade].filter(Boolean).join(", ")}</p>
      </div>}
      {mostrarPedido && <div className="rounded-md border p-3 text-sm space-y-1">
        {pedido.isLoading && <p>Carregando pedido...</p>}
        {pedido.error && <p className="text-destructive">Não foi possível carregar o pedido.</p>}
        {pedido.data && <>
          {pedido.data.itens.length === 0 && <p className="text-muted-foreground">Pedido ainda sem itens.</p>}
          {pedido.data.itens.map((i, n) => <p key={n} className="flex justify-between gap-2"><span>{i.quantidade}x {i.descricao}</span><span>{moeda(i.subtotal)}</span></p>)}
          <p className="flex justify-between border-t pt-1"><span>Taxa de entrega</span><span>{moeda(pedido.data.taxa)}</span></p>
          <p className="flex justify-between font-bold"><span>Total</span><span>{moeda(pedido.data.total)}</span></p>
          {pedido.data.formaPagamento && <p>Pagamento: {pedido.data.formaPagamento}{pedido.data.valorRecebido ? ` (troco para ${moeda(pedido.data.valorRecebido)})` : ""}</p>}
          {pedido.data.observacoes && <p className="text-muted-foreground">{pedido.data.observacoes}</p>}
        </>}
      </div>}
      <div className="grid grid-cols-3 gap-2">
        <Button className="min-h-12" disabled={ocupado} onClick={() => responderEntrega(true)}>SIM</Button>
        <Button className="min-h-12" variant="destructive" disabled={ocupado} onClick={() => responderEntrega(false)}>NÃO</Button>
        <Button className="min-h-12" variant="outline" disabled={ocupado} onClick={() => setMostrarPedido(v => !v)}>VER PEDIDO</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
