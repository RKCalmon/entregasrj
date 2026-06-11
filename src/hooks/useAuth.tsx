import { useCallback, useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export interface ProfileInfo {
  id: string;
  nome: string;
  email: string;
  cargo_id: string | null;
  cargo_nome: string | null;
  roles: string[];
  must_change_password: boolean;
}

export function useAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileInfo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((_event, sess) => {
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
        .select("id, nome, email, cargo_id, must_change_password, cargos(nome)")
        .eq("id", uid)
        .maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", uid),
    ]);
    setProfile({
      id: uid,
      nome: prof?.nome ?? "",
      email: prof?.email ?? "",
      cargo_id: prof?.cargo_id ?? null,
      cargo_nome: (prof as any)?.cargos?.nome ?? null,
      roles: (roles ?? []).map((r) => r.role),
      must_change_password: (prof as any)?.must_change_password ?? false,
    });
  }, []);

  useEffect(() => {
    if (!user) {
      setProfile(null);
      return;
    }
    loadProfile(user.id);
  }, [user, loadProfile]);

  const refetchProfile = useCallback(async () => {
    if (user) await loadProfile(user.id);
  }, [user, loadProfile]);

  const isAdminOrManager = (profile?.roles ?? []).some((r) => r === "admin" || r === "manager");
  const isCaixa = (profile?.cargo_nome ?? "").toLowerCase() === "caixa";
  const canRegister = isAdminOrManager || isCaixa;

  return { session, user, profile, loading, isAdminOrManager, isCaixa, canRegister, refetchProfile };
}
