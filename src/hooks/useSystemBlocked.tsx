import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

export function useSystemBlocked() {
  const { isMaster } = useAuth();
  const { data } = useQuery({
    queryKey: ["empresa_config", "data_limite_acesso"],
    queryFn: async () => {
      const { data } = await supabase
        .from("empresa_config")
        .select("data_limite_acesso")
        .eq("id", true)
        .maybeSingle();
      return (data as any)?.data_limite_acesso as string | null;
    },
    staleTime: 30_000,
  });
  if (!data) return false;
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const limite = new Date(data + "T23:59:59");
  if (hoje <= limite) return false;
  if (isMaster) return false;
  return true;
}
