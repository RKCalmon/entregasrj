import { supabase } from "@/integrations/supabase/client";

const SELECT = "id, nome, telefone, whatsapp, cpf, email, cargo_id, cargos(nome)";

/**
 * Localiza o cadastro de equipe (funcionários) do usuário logado no depósito
 * ativo. Usado por telas do portal quando a pessoa não é cliente — ex.: o
 * entregador em "Meus dados". Busca pelo vínculo da conta e, sem ele, pelos
 * identificadores atuais do perfil (e-mail de acesso, celular ou CPF).
 */
export async function buscarFuncionarioDoUsuario(
  userId: string,
  userEmail?: string | null,
  depositoId?: string | null,
): Promise<any | null> {
  async function buscar(montar: () => any) {
    let q = montar();
    if (depositoId) q = q.eq("deposito_id", depositoId);
    const { data, error } = await q.maybeSingle();
    if (error) throw error;
    return data as any;
  }

  const porConta = await buscar(() =>
    supabase.from("funcionarios").select(SELECT).eq("ativo", true).eq("auth_user_id", userId).limit(1));
  if (porConta) return porConta;

  const { data: prof } = await supabase
    .from("profiles")
    .select("cpf, telefone, email_acesso, email")
    .eq("id", userId)
    .maybeSingle();
  if (!prof) return null;

  const emailAcesso = (prof as any).email_acesso || userEmail || (prof as any).email || "";
  if (emailAcesso) {
    const porEmail = await buscar(() =>
      supabase.from("funcionarios").select(SELECT).eq("ativo", true).eq("email_acesso", emailAcesso).limit(1));
    if (porEmail) return porEmail;
  }

  const celular = (prof as any).telefone
    || emailAcesso.match(/^tel(\d{10,11})@gestao\.local$/)?.[1]
    || "";
  if (celular) {
    const porTelefone = await buscar(() =>
      supabase.from("funcionarios").select(SELECT).eq("ativo", true)
        .or(`telefone.eq.${celular},whatsapp.eq.${celular}`).limit(1));
    if (porTelefone) return porTelefone;
  }

  if ((prof as any).cpf) {
    const porCpf = await buscar(() =>
      supabase.from("funcionarios").select(SELECT).eq("ativo", true).eq("cpf", (prof as any).cpf).limit(1));
    if (porCpf) return porCpf;
  }

  return null;
}
