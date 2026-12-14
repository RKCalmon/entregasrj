import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { limparDepositoSelecionado } from "@/hooks/depositoStore";
import { useQuery } from "@tanstack/react-query";
import { nivelAtende } from "@/lib/acesso.shared";
import { buscarEquipeResumo } from "@/lib/equipe-resumo";
import {
  carregarAcessoDaLoja, chaveDoAcesso, LojaMudouDuranteConsulta, type ServidorDeAcesso,
} from "@/lib/acesso-loja";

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

// TODO(tipos do Lovable): meu_nivel, sou_master (0049) e sou_entregador (0054) entram nos tipos gerados.
const rpcAcesso = supabase as unknown as Pick<ServidorDeAcesso, "rpc">;

const servidorDeAcesso: ServidorDeAcesso = {
  rpc: (fn) => rpcAcesso.rpc(fn),
  async lojaGravadaNoPerfil(uid) {
    const { data, error } = await supabase.from("profiles").select("deposito_ativo_id").eq("id", uid).maybeSingle();
    if (error) throw error;
    return (data as { deposito_ativo_id?: string | null } | null)?.deposito_ativo_id ?? null;
  },
  equipeResumo: buscarEquipeResumo,
};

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
  // (useDepositoAtual) invalida tudo, então o nível é buscado de novo na loja nova. Como
  // meu_nivel lê a loja no servidor, a consulta confere a loja gravada depois do nível e
  // descarta o resultado de outra loja (LojaMudouDuranteConsulta): A → B → A não reaproveita
  // em A o nível de B.
  const lojaDoPerfil = perfil?.deposito_ativo_id ?? null;
  const acessoQuery = useQuery({
    queryKey: chaveDoAcesso(user?.id, lojaDoPerfil),
    queryFn: () => carregarAcessoDaLoja(servidorDeAcesso, user!.id, lojaDoPerfil),
    enabled: !!user && !!perfil,
    staleTime: 30_000,
    retry: (falhas, erro) => (erro instanceof LojaMudouDuranteConsulta ? falhas < 2 : falhas < 3),
  });
  const lojaMudou = acessoQuery.error instanceof LojaMudouDuranteConsulta;
  // O perfil em cache ainda aponta a loja antiga: relê para a chave seguir a loja gravada e,
  // se a loja voltou a ser a mesma, confere o nível de novo (nunca fica preso carregando).
  const refetchPerfil = profileQuery.refetch;
  const refetchNivel = acessoQuery.refetch;
  useEffect(() => {
    if (lojaMudou) void refetchPerfil().then(() => refetchNivel());
  }, [lojaMudou, refetchPerfil, refetchNivel]);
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
  // R33: o app do entregador ("Minhas entregas", aviso de aceite, menu) vale para quem é
  // entregador em QUALQUER loja; ele lista as entregas de todas e só escolhe loja para pedir.
  const isEntregador = acesso?.entregador ?? false;
  // Sem dado ainda, a falha da consulta (do perfil ou do nível) sobe para a tela; nunca vira
  // "sem acesso". Com dado anterior, uma nova falha mantém o que já foi conferido. A troca de
  // loja no meio da consulta não é falha: fica carregando até a chave seguir a loja nova.
  const erroAcesso = user
    ? (!profileQuery.data && profileQuery.error) || (!acessoQuery.data && !lojaMudou && acessoQuery.error) || null
    : null;
  const carregandoAcesso = !!user && !erroAcesso
    && (profileQuery.isPending || acessoQuery.isPending || (lojaMudou && !acessoQuery.data));

  return {
    session, user, profile, nivel, erroAcesso, refetchAcesso,
    loading: loading || carregandoAcesso,
    isAdminOrManager, isCaixa, canRegister, isMaster, isEntregador, refetchProfile,
  };
}
