import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEffect, useRef, useState } from "react";

const LS_KEY = "deposito_atual_id";

export interface DepositoInfo {
  id: string;
  nome: string;
  slug: string;
  ativo: boolean;
}

export function useDepositoAtual() {
  const { user } = useAuth();
  const qc = useQueryClient();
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

  const persistidoRef = useRef<string | null>(null);

  /**
   * Persiste o depósito ativo no perfil — é ele que o RLS usa para isolar os dados.
   * Depois de gravar, revalida as consultas para que os dados apareçam
   * imediatamente, sem precisar atualizar a página.
   */
  async function persistir(id: string) {
    if (!user?.id) return;
    if (persistidoRef.current === id) return;
    persistidoRef.current = id;
    await supabase.from("profiles").update({ deposito_ativo_id: id } as any).eq("id", user.id);
    await qc.invalidateQueries();
  }

  useEffect(() => {
    if (!depositos.length) return;
    const valido = selecionado && depositos.some((d) => d.id === selecionado);
    // Só escolhe automaticamente quando o usuário pertence a um único depósito.
    if (!valido && depositos.length === 1) {
      const first = depositos[0].id;
      setSelecionado(first);
      try { window.localStorage.setItem(LS_KEY, first); } catch {}
      persistir(first);
    } else if (valido) {
      persistir(selecionado!);
    }
    if (selecionado && !depositos.some((d) => d.id === selecionado)) {
      try { window.localStorage.removeItem(LS_KEY); } catch {}
      setSelecionado(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depositos, selecionado, user?.id]);

  async function trocar(id: string) {
    setSelecionado(id);
    try { window.localStorage.setItem(LS_KEY, id); } catch {}
    persistidoRef.current = null;
    await persistir(id);
    qc.invalidateQueries();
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
