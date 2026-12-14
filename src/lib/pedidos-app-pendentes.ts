import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { linhasDasEscolhas, type RetratoEscolhas } from "@/lib/opcoes.shared";
import { SUBTITULO_SEM_GELO } from "@/lib/sem-gelo";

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
/**
 * As linhas das escolhas de um item de pedidos_app.itens (linhasDasEscolhas): o retrato gravado
 * pelo servidor e a observação. Pedido antigo, sem `escolhas`, não tem linhas; o "(sem gelo)" sem
 * observação vira a observação (com observação, ele já vem dentro dela).
 */
export function linhasDoItemPedido(item: unknown): string[] {
  if (!item || typeof item !== "object" || Array.isArray(item)) return [];
  const i = item as { escolhas?: unknown; observacao?: unknown; sem_gelo?: unknown };
  const retrato = i.escolhas && typeof i.escolhas === "object" && !Array.isArray(i.escolhas)
    ? i.escolhas as RetratoEscolhas : null;
  const observacao = typeof i.observacao === "string" && i.observacao.trim()
    ? i.observacao : i.sem_gelo === true ? SUBTITULO_SEM_GELO : null;
  return linhasDasEscolhas(retrato, observacao);
}
