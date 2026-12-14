import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** `intervalo`: telas públicas sem `useRealtimeSync` (o cardápio `/$slug`) passam um fallback em ms. */
export function useDisponibilidadeEntregas(depositoId: string | null | undefined, intervalo: number | false = false) {
  return useQuery({
    queryKey: ["disponibilidade-entregas", depositoId],
    enabled: !!depositoId,
    // O tempo real invalida esta consulta na hora; o intervalo é só um fallback.
    refetchInterval: intervalo,
    staleTime: 0,
    queryFn: async () => {
      if (!depositoId) return false;
      const { data, error } = await supabase.rpc("entregas_disponiveis", { _deposito_id: depositoId });
      if (error) throw new Error("Não foi possível consultar a disponibilidade das entregas.");
      return data === true;
    },
  });
}