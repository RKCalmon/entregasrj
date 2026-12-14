import { supabase } from "@/integrations/supabase/client";
import { rotuloOperador } from "@/lib/acesso.shared";
import { buscarEquipeResumo, type MembroEquipe } from "@/lib/equipe-resumo";

/**
 * Nome de quem abriu ou fechou o caixa, só pelo que a sessão pode ler:
 * 1. o perfil, quando visível (o próprio; Master lê todos; gerente lê os da loja);
 * 2. senão, equipe_resumo da loja ativa (inclui cadastros desativados);
 * 3. senão, um rótulo neutro: "Master" (is_super_admin) ou "Ex-funcionário".
 * Nunca lê profiles ou funcionarios além do que o RLS deixa. Erros sobem.
 */
export async function nomeDoOperador(userId: string, equipe?: MembroEquipe[]): Promise<string> {
  const { data: perfil, error } = await supabase.from("profiles").select("nome").eq("id", userId).maybeSingle();
  if (error) throw error;
  if (perfil?.nome?.trim()) return perfil.nome;
  const lista = equipe ?? await buscarEquipeResumo();
  const membro = lista.find((f) => f.user_id === userId);
  if (membro?.nome?.trim()) return membro.nome;
  const { data: master, error: erroMaster } = await supabase.rpc("is_super_admin", { _user_id: userId });
  if (erroMaster) throw erroMaster;
  return rotuloOperador(null, master === true);
}
