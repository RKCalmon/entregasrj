import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/** Retorna os dados do cliente logado no portal (nome + flags). */
export function useClientePortal() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["portal-cliente", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data: prof } = await supabase
        .from("profiles")
        .select("cpf, nome")
        .eq("id", user!.id)
        .maybeSingle();
      if (!prof?.cpf) return { nome: prof?.nome ?? null, pode_pedir_app: true };
      const { data: c } = await supabase
        .from("clientes")
        .select("nome, pode_pedir_app")
        .eq("cpf", prof.cpf)
        .maybeSingle();
      return {
        nome: (c?.nome ?? prof.nome) ?? null,
        pode_pedir_app: c?.pode_pedir_app ?? true,
      };
    },
  });
}
