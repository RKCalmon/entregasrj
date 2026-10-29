import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { subscribeToChanges } from "@/lib/realtime-sync";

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
    return subscribeToChanges(supabase, tablesKey.split(","), () => {
      for (const key of parsedKeys) void qc.invalidateQueries({ queryKey: key });
    });
  }, [tablesKey, keysKey, qc]);
}
