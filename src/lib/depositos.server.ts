export const SENHA_INICIAL_DIRETOR = "123456";

export async function exigirMaster(supabase: any, userId: string) {
  const { data, error } = await supabase.rpc("is_super_admin", { _user_id: userId });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Acesso negado: apenas o Master pode gerenciar estabelecimentos.");
}