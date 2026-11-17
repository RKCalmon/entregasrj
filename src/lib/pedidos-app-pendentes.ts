import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const pedidosAppPendentesOptions = (depositoId: string | null) => queryOptions({
  queryKey: ["pedidos-app-pendentes", depositoId],
  enabled: !!depositoId,
  queryFn: async () => {
    if (!depositoId) return [];
    const { data, error } = await supabase.from("pedidos_app")
      .select("*")
      .eq("deposito_id", depositoId)
      .eq("status", "pendente")
      .order("created_at", { ascending: true });
    if (error) throw error;
    // Dismissed alerts only silence the popup; they never filter this inbox.
    return data ?? [];
  },
});