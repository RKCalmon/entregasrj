import { supabase } from "@/integrations/supabase/client";

const SELECT = "id, nome, telefone, whatsapp, cpf, email, cargo_id, cargos(nome), cep, logradouro, numero, complemento, bairro, cidade, uf";

/**
 * Localiza o cadastro de equipe (funcionários) do usuário logado no estabelecimento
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
    supabase.from("funcionarios").select(SELECT).eq("ativo", true).eq("user_id", userId).limit(1));
  if (porConta) return porConta;

  const { data: prof } = await supabase
    .from("profiles")
    .select("cpf, telefone, email")
    .eq("id", userId)
    .maybeSingle();
  if (!prof) return null;

  // A conta pode ser identificada pelo e-mail sintético: tel<celular>@ ou <cpf>@gestao.local.
  const emailConta = userEmail || (prof as any).email || "";
  const celular = (prof as any).telefone
    || emailConta.match(/^tel(\d{10,11})@gestao\.local$/)?.[1]
    || "";
  if (celular) {
    const porTelefone = await buscar(() =>
      supabase.from("funcionarios").select(SELECT).eq("ativo", true)
        .or(`telefone.eq.${celular},whatsapp.eq.${celular}`).limit(1));
    if (porTelefone) return porTelefone;
  }

  const cpf = (prof as any).cpf || emailConta.match(/^(\d{11})@gestao\.local$/)?.[1] || "";
  if (cpf) {
    const porCpf = await buscar(() =>
      supabase.from("funcionarios").select(SELECT).eq("ativo", true).eq("cpf", cpf).limit(1));
    if (porCpf) return porCpf;
  }

  return null;
}
