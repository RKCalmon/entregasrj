import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useEffect, useRef, useSyncExternalStore } from "react";

const LS_KEY = "deposito_atual_id";

export interface DepositoInfo {
  id: string;
  nome: string;
  slug: string;
  ativo: boolean;
  logo_url?: string | null;
}

/* ------------------------------------------------------------------
 * Store global do depósito selecionado.
 * Todos os componentes que usam o hook compartilham o mesmo valor,
 * então a troca reflete imediatamente em toda a tela (header, menus...).
 * ------------------------------------------------------------------ */
let selecionadoAtual: string | null =
  typeof window !== "undefined" ? window.localStorage.getItem(LS_KEY) : null;
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
function getSnapshot() {
  return selecionadoAtual;
}
function setSelecionadoGlobal(id: string | null) {
  if (selecionadoAtual === id) return;
  selecionadoAtual = id;
  try {
    if (id) window.localStorage.setItem(LS_KEY, id);
    else window.localStorage.removeItem(LS_KEY);
  } catch {}
  listeners.forEach((l) => l());
}

/** Limpa o depósito escolhido (usado ao entrar/sair do sistema). */
export function limparDepositoSelecionado() {
  setSelecionadoGlobal(null);
}

export function useDepositoAtual() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const selecionado = useSyncExternalStore(subscribe, getSnapshot, () => null);

  const { data: depositos = [], isLoading } = useQuery({
    queryKey: ["meus_depositos", user?.id],
    enabled: !!user?.id,
    staleTime: 30_000,
    queryFn: async () => {
      const { data } = await supabase
        .from("usuario_depositos")
        .select("deposito_id, depositos(id, nome, slug, ativo)")
        .eq("user_id", user!.id);
      const lista = (data ?? [])
        .map((r: any) => r.depositos)
        .filter((d: any) => d && d.ativo) as DepositoInfo[];

      if (!lista.length) return lista;

      // Nome fantasia + logomarca vêm da configuração da empresa de cada depósito
      const { data: configs } = await supabase
        .from("empresa_config")
        .select("deposito_id, nome_fantasia, logo_url")
        .in("deposito_id", lista.map((d) => d.id));

      return lista.map((d) => {
        const cfg = (configs ?? []).find((c: any) => c.deposito_id === d.id) as any;
        return {
          ...d,
          nome: (cfg?.nome_fantasia?.trim() || d.nome) as string,
          logo_url: cfg?.logo_url ?? null,
        };
      });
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
      setSelecionadoGlobal(first);
      persistir(first);
    } else if (valido) {
      persistir(selecionado!);
    } else if (selecionado) {
      setSelecionadoGlobal(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depositos, selecionado, user?.id]);

  async function trocar(id: string) {
    setSelecionadoGlobal(id);
    persistidoRef.current = null;
    await persistir(id);
    await qc.invalidateQueries();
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
