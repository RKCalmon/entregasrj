import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { subscribeToCatalogo, subscribeToChanges } from "@/lib/realtime-sync";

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

/**
 * Telas públicas e do cliente: escuta o aviso sem dados do catálogo da loja
 * (canal catalogo:<deposito_id>, evento "mudou", 0051) e invalida as queryKeys informadas.
 * Cliente e visitante não leem as tabelas do catálogo, então o postgres_changes não lhes
 * mandaria nada. Atualiza no evento e ao reconectar; consulta só enquanto desconectado.
 */
export function useCatalogoRefresh(
  depositoId: string | null | undefined,
  queryKeys: readonly (readonly unknown[])[],
) {
  const qc = useQueryClient();
  const keysKey = JSON.stringify(queryKeys);

  useEffect(() => {
    if (!depositoId) return;
    const parsedKeys = JSON.parse(keysKey) as unknown[][];
    return subscribeToCatalogo(supabase, depositoId, () => {
      for (const key of parsedKeys) void qc.invalidateQueries({ queryKey: key });
    });
  }, [depositoId, keysKey, qc]);
}
