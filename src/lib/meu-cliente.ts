import { supabase } from "@/integrations/supabase/client";

/**
 * Localiza o cadastro de cliente do usuário logado.
 * Com CPF no perfil, busca por CPF; sem CPF, busca pelo celular da conta
 * (email sintético tel<celular>@gestao.local). Quando o estabelecimento ativo é
 * informado, restringe ao cadastro daquele estabelecimento.
 */
export async function buscarClienteDoUsuario(
  userId: string,
  userEmail?: string | null,
  select = "*",
  depositoId?: string | null,
): Promise<any | null> {
  if (depositoId) {
    const { data: vinculado, error } = await supabase.from("clientes").select(select)
      .eq("portal_usuario_id", userId).eq("deposito_id", depositoId).maybeSingle();
    // Falha temporária não significa que o cliente perdeu a autorização de fiado.
    if (error) throw error;
    if (vinculado) return vinculado;
  }
  const { data: prof } = await supabase
    .from("profiles")
    .select("cpf, nome, email")
    .eq("id", userId)
    .maybeSingle();

  async function buscar(campo: "cpf" | "celular", valor: string) {
    let q = supabase.from("clientes").select(select).limit(1);
    q =
      campo === "cpf"
        ? q.eq("cpf", valor)
        : q.or(`telefone.eq.${valor},whatsapp.eq.${valor}`);
    if (depositoId) q = q.eq("deposito_id", depositoId);
    const { data, error } = await q.maybeSingle();
    if (error) throw error;
    return data as any;
  }

  if (prof?.cpf) {
    const c = await buscar("cpf", prof.cpf);
    if (c) return { ...c, cpf: prof.cpf };
  }

  // Cliente sem CPF: a conta é identificada pelo celular.
  const celular = (userEmail || (prof as any)?.email || "").match(
    /^tel(\d{10,11})@gestao\.local$/,
  )?.[1];
  if (celular) {
    const c = await buscar("celular", celular);
    if (c) return { ...c, cpf: prof?.cpf ?? null };
  }

  return prof ? { nome: prof.nome, cpf: prof.cpf ?? null } : null;
}
