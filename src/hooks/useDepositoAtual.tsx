import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEffect, useState } from "react";

const LS_KEY = "deposito_atual_id";

export function useDepositoAtual() {
  const { user } = useAuth();
  const [selecionado, setSelecionado] = useState<string | null>(() =>
    typeof window !== "undefined" ? window.localStorage.getItem(LS_KEY) : null,
  );

  const { data: depositos = [], isLoading } = useQuery({
    queryKey: ["meus_depositos", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from("usuario_depositos")
        .select("deposito_id, depositos(id, nome, slug, ativo)")
        .eq("user_id", user!.id);
      return (data ?? [])
        .map((r: any) => r.depositos)
        .filter((d: any) => d && d.ativo);
    },
  });

  useEffect(() => {
    if (!depositos.length) return;
    if (!selecionado || !depositos.some((d: any) => d.id === selecionado)) {
      const first = depositos[0].id;
      setSelecionado(first);
      try { window.localStorage.setItem(LS_KEY, first); } catch {}
    }
  }, [depositos, selecionado]);

  function trocar(id: string) {
    setSelecionado(id);
    try { window.localStorage.setItem(LS_KEY, id); } catch {}
  }

  const atual = depositos.find((d: any) => d.id === selecionado) ?? depositos[0] ?? null;

  return {
    depositoId: (atual?.id as string | undefined) ?? null,
    deposito: atual,
    depositos,
    trocar,
    isLoading,
  };
}
