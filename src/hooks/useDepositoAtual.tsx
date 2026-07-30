import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEffect, useState } from "react";

const LS_KEY = "deposito_atual_id";

export interface DepositoInfo {
  id: string;
  nome: string;
  slug: string;
  ativo: boolean;
}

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
        .filter((d: any) => d && d.ativo) as DepositoInfo[];
    },
  });

  useEffect(() => {
    if (!depositos.length) return;
    const valido = selecionado && depositos.some((d) => d.id === selecionado);
    // Só escolhe automaticamente quando o usuário pertence a um único depósito.
    if (!valido && depositos.length === 1) {
      const first = depositos[0].id;
      setSelecionado(first);
      try { window.localStorage.setItem(LS_KEY, first); } catch {}
    }
    if (selecionado && !depositos.some((d) => d.id === selecionado)) {
      try { window.localStorage.removeItem(LS_KEY); } catch {}
      setSelecionado(null);
    }
  }, [depositos, selecionado]);

  function trocar(id: string) {
    setSelecionado(id);
    try { window.localStorage.setItem(LS_KEY, id); } catch {}
  }

  const atual =
    depositos.find((d) => d.id === selecionado) ??
    (depositos.length === 1 ? depositos[0] : null);

  return {
    depositoId: (atual?.id as string | undefined) ?? null,
    deposito: atual,
    depositos,
    trocar,
    isLoading,
    precisaSelecionar: !isLoading && depositos.length > 1 && !atual,
  };
}
