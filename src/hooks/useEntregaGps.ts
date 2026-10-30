import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { atualizarGpsEntrega } from "@/lib/tracking.functions";
import { GPS_INTERVAL_MS } from "@/lib/tracking.shared";

export function useEntregaGps(ids: string[]) {
  const enviar = useServerFn(atualizarGpsEntrega);
  const [estado, setEstado] = useState("Aguardando localização");
  const key = [...ids].sort().join(",");
  useEffect(() => {
    if (!key) { setEstado("Rastreamento encerrado"); return; }
    const entregas = key.split(",");
    let encerrado = false;
    let ocupado = false;
    let wakeLock: WakeLockSentinel | null = null;
    async function manterTela() {
      if (!encerrado && document.visibilityState === "visible" && "wakeLock" in navigator) {
        if (wakeLock && !wakeLock.released) return;
        try { wakeLock = await navigator.wakeLock.request("screen"); if (encerrado) await wakeLock.release(); } catch { /* best effort; não mantém GPS em segundo plano */ }
      }
    }
    async function atualizar() {
      if (encerrado || ocupado) return;
      // Não interromper por iniciativa do app ao abrir Maps/Waze.
      // O navegador ainda pode suspender GPS e temporizadores em segundo plano.
      if (!navigator.onLine) { setEstado("Sem internet · aguardando reconexão"); return; }
      if (!window.isSecureContext || !navigator.geolocation) { setEstado("Entrega não rastreavel"); return; }
      ocupado = true;
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 }));
        if (encerrado) return;
        const resultados = await Promise.allSettled(entregas.map(async entregaId => {
          if (encerrado) return;
          await enviar({ data: { entregaId, latitude: pos.coords.latitude, longitude: pos.coords.longitude, precisao: pos.coords.accuracy } });
        }));
        if (!encerrado) setEstado(resultados.every(r => r.status === "fulfilled") ? "Localização compartilhada" : "Aguardando atualização da localização");
      } catch { if (!encerrado) setEstado("Aguardando sinal de GPS"); }
      finally { ocupado = false; }
    }
    const voltar = () => { void manterTela(); void atualizar(); };
    void manterTela(); void atualizar();
    const timer = window.setInterval(() => void atualizar(), GPS_INTERVAL_MS);
    document.addEventListener("visibilitychange", voltar);
    window.addEventListener("online", voltar);
    window.addEventListener("focus", voltar);
    window.addEventListener("pageshow", voltar);
    return () => {
      encerrado = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", voltar);
      window.removeEventListener("online", voltar);
      window.removeEventListener("focus", voltar);
      window.removeEventListener("pageshow", voltar);
      void wakeLock?.release();
    };
  }, [key, enviar]);
  return estado;
}