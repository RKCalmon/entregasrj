// Presença dos entregadores: o app do entregador entra numa sala por estabelecimento
// (chave = id do cadastro na equipe) e a tela de Entregas lê quem está nela.
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

const sala = (depositoId: string) => `entregadores-online-${depositoId}`;

/** Mantém o entregador marcado como online, em cada estabelecimento dele, enquanto o app estiver aberto. */
export function useAnunciarEntregadorOnline(funcionarios: { id: string; depositoId: string }[]) {
  const chave = funcionarios.map(f => `${f.depositoId}:${f.id}`).sort().join(",");
  useEffect(() => {
    if (!chave) return;
    const porDeposito = new Map<string, string[]>();
    for (const par of chave.split(",")) {
      const [dep, id] = par.split(":");
      porDeposito.set(dep, [...(porDeposito.get(dep) ?? []), id]);
    }
    const canais = [...porDeposito].map(([dep, ids]) => {
      const channel = supabase.channel(sala(dep), { config: { presence: { key: ids[0] } } });
      channel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") await channel.track({ ids, em: new Date().toISOString() });
      });
      return channel;
    });
    return () => { for (const c of canais) void supabase.removeChannel(c); };
  }, [chave]);
}

/** Lista os ids dos entregadores com o app aberto agora. */
export function useEntregadoresOnline(depositoId: string | null | undefined) {
  const [online, setOnline] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!depositoId) return;
    const channel = supabase.channel(sala(depositoId));
    const sync = () => {
      const estado = channel.presenceState() as Record<string, Array<{ ids?: string[] }>>;
      const s = new Set<string>();
      for (const [k, metas] of Object.entries(estado)) {
        s.add(k);
        for (const m of metas) for (const id of m.ids ?? []) s.add(id);
      }
      setOnline(s);
    };
    channel.on("presence", { event: "sync" }, sync).on("presence", { event: "join" }, sync).on("presence", { event: "leave" }, sync).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [depositoId]);
  return online;
}
