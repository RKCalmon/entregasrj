import { useCallback, useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { limparDepositoSelecionado } from "@/hooks/depositoStore";
import { useQuery } from "@tanstack/react-query";
import { cargoEntregador } from "@/lib/entregador.shared";

export interface ProfileInfo {
  id: string;
  nome: string;
  email: string;
  cpf: string | null;
  cargo_id: string | null;
  cargo_nome: string | null;
  roles: string[];
  must_change_password: boolean;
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
    const [{ data: prof }, { data: roles }] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, nome, email, cpf, cargo_id, must_change_password, cargos(nome)")
        .eq("id", uid)
        .maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", uid),
    ]);

    let cargoNome: string | null = (prof as any)?.cargos?.nome ?? null;
    let cargoId: string | null = prof?.cargo_id ?? null;

    // Fallback: buscar cargo via funcionarios (por user_id ou cpf)
    if (!cargoNome) {
      const cpf = (prof as any)?.cpf ?? null;
      let func: any = null;
      const byUser = await supabase
        .from("funcionarios")
        .select("cargo_id, cargos(nome)")
        .eq("user_id", uid)
        .maybeSingle();
      func = byUser.data;
      if (!func && cpf) {
        const byCpf = await supabase
          .from("funcionarios")
          .select("cargo_id, cargos(nome)")
          .eq("cpf", cpf)
          .maybeSingle();
        func = byCpf.data;
      }
      if (func) {
        cargoId = func.cargo_id ?? cargoId;
        cargoNome = (func as any)?.cargos?.nome ?? cargoNome;
      }
    }

    return {
      id: uid,
      nome: prof?.nome ?? "",
      email: prof?.email ?? "",
      cpf: (prof as any)?.cpf ?? null,
      cargo_id: cargoId,
      cargo_nome: cargoNome,
      roles: (roles ?? []).map((r) => r.role),
      must_change_password: (prof as any)?.must_change_password ?? false,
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
  const profile = user ? profileQuery.data ?? null : null;
  const refetchProfile = useCallback(async () => {
    if (user) await profileQuery.refetch();
  }, [user, profileQuery.refetch]);

  const isAdminOrManager = (profile?.roles ?? []).some((r) => r === "admin" || r === "manager");
  const isCaixa = (profile?.cargo_nome ?? "").toLowerCase() === "caixa";
  const canRegister = isAdminOrManager || isCaixa;
  const isEntregador = cargoEntregador(profile?.cargo_nome);
  const cpfDigits = (profile?.cpf ?? "").replace(/\D/g, "");
  const isMaster = cpfDigits === "12553244738";

  return { session, user, profile, loading: loading || (!!user && profileQuery.isPending), isAdminOrManager, isCaixa, canRegister, isMaster, isEntregador, refetchProfile };
}
