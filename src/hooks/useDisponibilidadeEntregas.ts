import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useDisponibilidadeEntregas(depositoId: string | null | undefined) {
  return useQuery({
    queryKey: ["disponibilidade-entregas", depositoId],
    enabled: !!depositoId,
    refetchInterval: 15_000,
    staleTime: 0,
    queryFn: async () => {
      if (!depositoId) return false;
      const { data, error } = await supabase.rpc("entregas_disponiveis", { _deposito_id: depositoId });
      if (error) throw new Error("Não foi possível consultar a disponibilidade das entregas.");
      return data === true;
    },
  });
}