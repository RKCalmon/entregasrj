import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listarAceitesPendentesEntregador, responderEntregaEntregador, verPedidoEntregador } from "@/lib/tracking.functions";
import { useAuth } from "@/hooks/useAuth";
import { useAnunciarEntregadorOnline } from "@/hooks/useEntregadoresOnline";
import { appMessage } from "@/components/AppMessage";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Truck, MapPin } from "lucide-react";

const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** No app do entregador: marca-o como online e pergunta se aceita cada entrega
 * para a qual foi selecionado (SIM / NÃO / VER PEDIDO). */
export function EntregadorNotifier() {
  const { user, isEntregador } = useAuth();
  const qc = useQueryClient();
  const listar = useServerFn(listarAceitesPendentesEntregador);
  const responder = useServerFn(responderEntregaEntregador);
  const verPedido = useServerFn(verPedidoEntregador);
  const habilitado = isEntregador && !!user;
  // Avisos de TODOS os estabelecimentos em que a pessoa é entregador.
  const { data } = useQuery({ queryKey: ["aceites-pendentes-entregador", user?.id], queryFn: () => listar(), enabled: habilitado, refetchInterval: false });
  useAnunciarEntregadorOnline(data?.funcionarios ?? []);
  const pendente = data?.pendentes[0] ?? null;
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
      await qc.invalidateQueries({ queryKey: ["aceites-pendentes-entregador"] }); void qc.invalidateQueries({ queryKey: ["minhas-entregas"] });
    } catch (e) {
      appMessage.error(e instanceof Error ? e.message : "Não foi possível responder à entrega.");
      await qc.invalidateQueries({ queryKey: ["aceites-pendentes-entregador"] }); void qc.invalidateQueries({ queryKey: ["minhas-entregas"] });
    } finally { setOcupado(false); }
  }

  return <Dialog open={!!pendente} onOpenChange={() => { /* precisa responder */ }}>
    <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto" onInteractOutside={e => e.preventDefault()} onEscapeKeyDown={e => e.preventDefault()}>
      {pendente && <div className="flex flex-col items-center gap-2 pt-2">
        {pendente.depositoLogo
          ? <img src={pendente.depositoLogo} alt={`Logomarca ${pendente.depositoNome}`} className="h-20 w-20 rounded-lg bg-white object-contain border" />
          : null}
        <p className="font-bold text-center">{pendente.depositoNome}</p>
      </div>}
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Truck className="h-5 w-5 text-primary" />Nova entrega para você</DialogTitle>
        <DialogDescription>Você foi selecionado para a entrega do pedido #{pendente?.pedidoNumero ?? ""}. Aceita fazer esta entrega?</DialogDescription>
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
          {pedido.data.itens.map((i, n) => {
            const linhas = i.observacoes ? [...i.linhas, `OBS: ${i.observacoes}`] : i.linhas;
            return <div key={n}>
              <p className="flex justify-between gap-2"><span className="min-w-0 break-words">{i.quantidade}x {i.descricao}</span><span className="shrink-0 whitespace-nowrap">{moeda(i.subtotal)}</span></p>
              {linhas.length > 0 && <ul className="pl-3 text-xs text-muted-foreground">{linhas.map((l, k) => <li key={k}>{l}</li>)}</ul>}
            </div>;
          })}
          <p className="flex justify-between border-t pt-1"><span>Taxa de entrega</span><span>{moeda(pedido.data.taxa)}</span></p>
          <p className="flex justify-between font-bold"><span>Total</span><span>{moeda(pedido.data.total)}</span></p>
          {pedido.data.formaPagamento && <p>Pagamento: {pedido.data.formaPagamento}{pedido.data.valorRecebido ? ` (troco para ${moeda(pedido.data.valorRecebido)})` : ""}</p>}
          {pedido.data.observacoes && <p className="text-muted-foreground">{pedido.data.observacoes}</p>}
        </>}
      </div>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Button className="min-h-12" disabled={ocupado} onClick={() => responderEntrega(true)}>SIM</Button>
        <Button className="min-h-12" variant="destructive" disabled={ocupado} onClick={() => responderEntrega(false)}>NÃO</Button>
        <Button className="col-span-2 min-h-12 sm:col-span-1" variant="outline" disabled={ocupado} onClick={() => setMostrarPedido(v => !v)}>VER PEDIDO</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
