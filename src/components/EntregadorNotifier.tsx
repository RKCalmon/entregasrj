import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listarMinhasEntregas } from "@/lib/tracking.functions";
import { useAuth } from "@/hooks/useAuth";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Truck } from "lucide-react";

export function EntregadorNotifier() {
  const { user, isEntregador } = useAuth();
  const { depositoId } = useDepositoAtual();
  const listar = useServerFn(listarMinhasEntregas);
  const habilitado = isEntregador;
  const { data = [] } = useQuery({ queryKey: ["minhas-entregas", user?.id, depositoId, "ativas"], queryFn: () => depositoId ? listar({ data: { depositoId, historico: false } }) : Promise.resolve([]), enabled: habilitado && !!user && !!depositoId, refetchInterval: 15_000 });
  const [novas, setNovas] = useState(false);
  useEffect(() => {
    if (!habilitado || !user) return;
    const key = `entregas-avisadas:${user.id}:${depositoId}`;
    let vistos: string[] = [];
    try { vistos = JSON.parse(sessionStorage.getItem(key) ?? "[]"); } catch { /* empty */ }
    const ids = data.map(e => e.id);
    if (ids.some(id => !vistos.includes(id))) setNovas(true);
    sessionStorage.setItem(key, JSON.stringify([...new Set([...vistos, ...ids])]));
  }, [data, user?.id, depositoId, habilitado]);
  useEffect(() => {
    if (!novas) return;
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
  }, [novas]);
  return <Dialog open={novas} onOpenChange={setNovas}><DialogContent className="max-w-sm"><DialogHeader><DialogTitle className="flex items-center gap-2"><Truck className="h-5 w-5 text-primary" />Nova entrega para você</DialogTitle></DialogHeader><p>Você tem uma entrega para fazer.</p><Button asChild onClick={() => setNovas(false)}><Link to="/portal/entregas">Ver minhas entregas</Link></Button><Button variant="outline" onClick={() => setNovas(false)}>Ok</Button></DialogContent></Dialog>;
}