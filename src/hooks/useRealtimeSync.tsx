import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const TABLES = [
  "clientes", "produtos", "vendas", "venda_itens", "entregas",
  "cliente_lancamentos", "caixa_movimentos", "caixa_sessoes",
  "estoque_movimentos", "fornecedores", "funcionarios",
  "categorias", "cargos", "empresa_config", "auditoria",
  "pedidos_app", "notificacoes", "produto_tags", "tags", "mesas",
];

/**
 * Assina realtime para as principais tabelas e invalida o cache do React Query
 * em qualquer alteração. Use uma única vez no layout raiz autenticado.
 */
export function useRealtimeSync() {
  const qc = useQueryClient();
  useEffect(() => {
    const channel = supabase.channel("realtime-global");
    TABLES.forEach((t) => {
      channel.on(
        "postgres_changes" as any,
        { event: "*", schema: "public", table: t },
        () => {
          qc.invalidateQueries();
        },
      );
    });
    channel.subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [qc]);
}
