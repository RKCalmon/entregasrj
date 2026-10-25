import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * Assina mudanças em tempo real (postgres_changes) nas tabelas informadas e
 * invalida as queryKeys correspondentes, fazendo a tela atualizar imediatamente.
 * Cada assinatura usa um canal com nome único e é removida ao desmontar.
 */
export function useRealtimeRefresh(
  tables: readonly string[],
  queryKeys: readonly (readonly unknown[])[],
) {
  const qc = useQueryClient();
  const tablesKey = tables.join(",");
  const keysKey = JSON.stringify(queryKeys);

  useEffect(() => {
    const parsedKeys = JSON.parse(keysKey) as unknown[][];
    const channel = supabase.channel(`rt-${Math.random().toString(36).slice(2)}`);
    for (const table of tablesKey.split(",")) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => {
          for (const key of parsedKeys) {
            qc.invalidateQueries({ queryKey: key });
          }
        },
      );
    }
    channel.subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [tablesKey, keysKey, qc]);
}
