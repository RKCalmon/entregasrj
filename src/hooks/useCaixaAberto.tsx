import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useDepositoAtual } from "@/hooks/useDepositoAtual";

export interface CaixaSessao {
  id: string;
  aberto_por: string;
  aberto_em: string;
  valor_abertura: number;
  status: "aberta" | "fechada";
  observacoes: string | null;
}

export function useCaixaAberto() {
  const { depositoId } = useDepositoAtual();
  return useQuery({
    queryKey: ["caixa_aberto", depositoId],
    enabled: !!depositoId,
    queryFn: async () => {
      const { data } = await supabase
        .from("caixa_sessoes")
        .select("*")
        .eq("status", "aberta")
        .eq("deposito_id", depositoId!)
        .order("aberto_em", { ascending: false })
        .limit(1)
        .maybeSingle();
      return (data as CaixaSessao | null) ?? null;
    },
  });
}
