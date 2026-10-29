import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { REALTIME_TABLES, subscribeToChanges } from "@/lib/realtime-sync";

/**
 * Assina realtime para as principais tabelas e invalida o cache do React Query
 * em qualquer alteração. Use uma única vez no layout raiz autenticado.
 */
export function useRealtimeSync() {
  const qc = useQueryClient();
  useEffect(() => subscribeToChanges(supabase, REALTIME_TABLES, () => {
    void qc.invalidateQueries();
  }), [qc]);
}
