import { useEffect, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export interface ProfileInfo {
  id: string;
  nome: string;
  email: string;
  cargo_id: string | null;
  cargo_nome: string | null;
  roles: string[];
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

  useEffect(() => {
    if (!user) {
      setProfile(null);
      return;
    }
    (async () => {
      const [{ data: prof }, { data: roles }] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, nome, email, cargo_id, cargos(nome)")
          .eq("id", user.id)
          .maybeSingle(),
        supabase.from("user_roles").select("role").eq("user_id", user.id),
      ]);
      setProfile({
        id: user.id,
        nome: prof?.nome ?? user.email ?? "",
        email: prof?.email ?? user.email ?? "",
        cargo_id: prof?.cargo_id ?? null,
        cargo_nome: (prof as any)?.cargos?.nome ?? null,
        roles: (roles ?? []).map((r) => r.role),
      });
    })();
  }, [user]);

  const isAdminOrManager = (profile?.roles ?? []).some((r) => r === "admin" || r === "manager");

  return { session, user, profile, loading, isAdminOrManager };
}
