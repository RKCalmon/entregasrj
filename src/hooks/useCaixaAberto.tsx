import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface CaixaSessao {
  id: string;
  aberto_por: string;
  aberto_em: string;
  valor_abertura: number;
  status: "aberta" | "fechada";
  observacoes: string | null;
}

export function useCaixaAberto() {
  return useQuery({
    queryKey: ["caixa_aberto"],
    queryFn: async () => {
      const { data } = await supabase
        .from("caixa_sessoes")
        .select("*")
        .eq("status", "aberta")
        .maybeSingle();
      return (data as CaixaSessao | null) ?? null;
    },
  });
}
