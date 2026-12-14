import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { limparDepositoSelecionado } from "@/hooks/depositoStore";
import { useQuery } from "@tanstack/react-query";
import { nivelAtende, nivelDe, type Nivel } from "@/lib/acesso.shared";
import { buscarEquipeResumo } from "@/lib/equipe-resumo";

export interface ProfileInfo {
  id: string;
  nome: string;
  email: string;
  cpf: string | null;
  cargo_id: string | null;
  cargo_nome: string | null;
  deposito_ativo_id: string | null;
  must_change_password: boolean;
}

/** Nível na loja ativa (meu_nivel), Master (sou_master) e o cargo da pessoa nessa loja. */
type Acesso = { nivel: Nivel | null; master: boolean; cargoNome: string | null };

// TODO(Task 11): meu_nivel e sou_master (0049) entram nos tipos gerados na regeneração.
const rpcAcesso = supabase as unknown as {
  rpc: (fn: "meu_nivel" | "sou_master") => PromiseLike<{ data: unknown; error: Error | null }>;
};

async function carregarAcesso(uid: string): Promise<Acesso> {
  const [nivelRes, masterRes] = await Promise.all([rpcAcesso.rpc("meu_nivel"), rpcAcesso.rpc("sou_master")]);
  // Falha na consulta não é "sem nível": o erro sobe e a tela mostra a falha (AGENTS.md).
  if (nivelRes.error) throw nivelRes.error;
  if (masterRes.error) throw masterRes.error;
  const nivel = nivelDe(nivelRes.data);
  const master = masterRes.data === true;
  // O cargo exibido é o do cadastro de equipe na loja ativa (equipe_resumo, sem ler funcionarios).
  let cargoNome: string | null = null;
  if (nivelAtende(nivel, "equipe", master)) {
    const equipe = await buscarEquipeResumo();
    cargoNome = equipe.find((f) => f.user_id === uid && f.ativo)?.cargo_nome ?? null;
  }
  return { nivel, master, cargoNome };
}

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, sess) => {
      if (event === "SIGNED_OUT") limparDepositoSelecionado();
      setSession(sess);
      setUser(sess?.user ?? null);
    });
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setUser(data.session?.user ?? null);
      setLoading(false);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const loadProfile = useCallback(async (uid: string) => {
    const { data: prof, error } = await supabase
      .from("profiles")
      .select("id, nome, email, cpf, cargo_id, must_change_password, deposito_ativo_id, cargos(nome)")
      .eq("id", uid)
      .maybeSingle();
    if (error) throw error;
    return {
      id: uid,
      nome: prof?.nome ?? "",
      email: prof?.email ?? "",
      cpf: prof?.cpf ?? null,
      cargo_id: prof?.cargo_id ?? null,
      cargo_nome: (prof as { cargos?: { nome?: string } | null } | null)?.cargos?.nome ?? null,
      deposito_ativo_id: (prof as { deposito_ativo_id?: string | null } | null)?.deposito_ativo_id ?? null,
      must_change_password: prof?.must_change_password ?? false,
    } satisfies ProfileInfo;
  }, []);

  // Compartilha a mesma identidade entre layout, menu e tela inicial.
  // Instâncias independentes não podem manter cargos divergentes.
  const profileQuery = useQuery({
    queryKey: ["auth-profile", user?.id],
    queryFn: () => user ? loadProfile(user.id) : Promise.resolve(null),
    enabled: !!user,
    staleTime: 30_000,
  });
  const perfil = user ? profileQuery.data ?? null : null;

  // O nível é por loja: a chave acompanha a loja ativa gravada no perfil, e a troca de loja
  // (useDepositoAtual) invalida tudo, então o nível é buscado de novo na loja nova.
  const acessoQuery = useQuery({
    queryKey: ["auth-nivel", user?.id, perfil?.deposito_ativo_id ?? null],
    queryFn: () => carregarAcesso(user!.id),
    enabled: !!user && !!perfil,
    staleTime: 30_000,
  });
  const acesso = user ? acessoQuery.data ?? null : null;

  const profile: ProfileInfo | null = useMemo(() => perfil
    ? { ...perfil, cargo_nome: acesso?.cargoNome ?? perfil.cargo_nome ?? (acesso?.master ? "Master" : null) }
    : null, [perfil, acesso]);
  const refetchProfile = useCallback(async () => {
    if (user) await Promise.all([profileQuery.refetch(), acessoQuery.refetch()]);
  }, [user, profileQuery.refetch, acessoQuery.refetch]);
  const refetchAcesso = useCallback(async () => {
    if (user) await Promise.all([profileQuery.refetch(), acessoQuery.refetch()]);
  }, [user, profileQuery.refetch, acessoQuery.refetch]);

  const nivel = acesso?.nivel ?? null;
  const isMaster = acesso?.master ?? false;
  const isAdminOrManager = nivelAtende(nivel, "gerente", isMaster);
  const isCaixa = nivelAtende(nivel, "equipe", isMaster);
  const canRegister = isCaixa;
  const isEntregador = nivel === "entregador";
  // Sem dado ainda, a falha da consulta (do perfil ou do nível) sobe para a tela; nunca vira
  // "sem acesso". Com dado anterior, uma nova falha mantém o que já foi conferido.
  const erroAcesso = user
    ? (!profileQuery.data && profileQuery.error) || (!acessoQuery.data && acessoQuery.error) || null
    : null;
  const carregandoAcesso = !!user && !erroAcesso && (profileQuery.isPending || acessoQuery.isPending);

  return {
    session, user, profile, nivel, erroAcesso, refetchAcesso,
    loading: loading || carregandoAcesso,
    isAdminOrManager, isCaixa, canRegister, isMaster, isEntregador, refetchProfile,
  };
}
