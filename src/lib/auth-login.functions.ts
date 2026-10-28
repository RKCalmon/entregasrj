import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { emailDeIdentificador, mapearCandidatos, type CandidatoLogin, type RespostaLogin } from "./auth-login.shared";

export type { CandidatoLogin, RespostaLogin } from "./auth-login.shared";

/**
 * Resolve um identificador de login (CPF ou celular) para o e-mail sintético
 * usado pela conta de auth. CPF: usa direto. Celular: busca em `clientes` por
 * telefone/whatsapp. Quando o mesmo celular pertence a mais de um cadastro,
 * devolve a lista de cadastros para o usuário escolher — nunca bloqueia o acesso.
 * Clientes sem CPF têm a conta identificada pelo celular.
 */
export const resolverLoginIdentificador = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({ identificador: z.string().min(1) }),
  )
  .handler(async ({ data }): Promise<RespostaLogin> => {
    const digits = (data.identificador || "").replace(/\D/g, "");
    if (!digits) throw new Error("Informe seu CPF ou celular.");

    if (digits.length === 11 && isCpf(digits)) {
      return { email: `${digits}@gestao.local` };
    }

    if (digits.length === 10 || digits.length === 11) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const [{ data: rows, error }, { data: equipe, error: equipeError }] = await Promise.all([supabaseAdmin
        .from("clientes")
        .select("cpf, telefone, whatsapp, nome, deposito_id, portal_usuario_id, depositos(nome)")
        .or(`telefone.eq.${digits},whatsapp.eq.${digits}`),
        supabaseAdmin.from('funcionarios').select('cpf,telefone,whatsapp,nome,deposito_id,user_id,depositos(nome)')
          .eq('ativo', true).or(`telefone.eq.${digits},whatsapp.eq.${digits}`),
      ]);
      if (error || equipeError) throw new Error('Não foi possível consultar o cadastro. Tente novamente.');

      const resolvedRows = await Promise.all((rows ?? []).map(async row => {
        if (!row.portal_usuario_id) return row;
        const { data: profile } = await supabaseAdmin.from("profiles").select("email, cpf").eq("id", row.portal_usuario_id).maybeSingle();
        return profile?.email ? { ...row, email_acesso: profile.email } : row;
      }));
      const equipeResolvida = await Promise.all((equipe ?? []).map(async row => {
        let q = supabaseAdmin.from('profiles').select('email');
        q = row.user_id ? q.eq('id', row.user_id) : q.eq('cpf', row.cpf);
        const { data: profile, error: profileError } = await q.maybeSingle();
        if (profileError) throw new Error('Não foi possível consultar o acesso da equipe.');
        return profile?.email ? { ...row, email_acesso: profile.email } : row;
      }));
      const candidatosClientes = mapearCandidatos(resolvedRows);
      const candidatos = mapearCandidatos([...equipeResolvida, ...resolvedRows]);
      if (candidatos.length === 0) throw new Error("Celular não encontrado.");
      // Garante que todo cliente cadastrado tenha conta de acesso — cadastros
      // antigos ou incompletos são provisionados aqui com a senha inicial 123456.
      for (const c of candidatosClientes) await garantirContaCliente(supabaseAdmin, c);
      if (candidatos.length === 1) return { email: candidatos[0].email || emailDeIdentificador(candidatos[0].identificador, candidatos[0].tipo) };
      return { candidatos };
    }

    throw new Error("CPF ou celular inválido.");
  });

const DEFAULT_PASSWORD = "123456";

/**
 * Garante que o cliente tenha uma conta de auth. Se o cadastro existe mas a
 * conta nunca foi criada (cadastros antigos ou falhas anteriores), cria agora
 * com a senha inicial 123456 e troca obrigatória no primeiro acesso.
 */
async function garantirContaCliente(supabaseAdmin: any, c: CandidatoLogin) {
  const email = emailDeIdentificador(c.identificador, c.tipo);
  const { data: prof } = await supabaseAdmin
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (prof?.id) return;

  const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password: DEFAULT_PASSWORD,
    email_confirm: true,
    user_metadata: {
      nome: c.nome || "Cliente",
      cpf: c.cpf || null,
      telefone: c.tipo === "telefone" ? c.identificador : null,
      role: "cliente",
      must_change_password: true,
      deposito_id: c.deposito_id,
    },
  });
  if (error && !error.message.toLowerCase().includes("already")) return;

  const userId = created?.user?.id;
  if (userId && c.deposito_id) {
    await supabaseAdmin
      .from("usuario_depositos")
      .upsert({ user_id: userId, deposito_id: c.deposito_id } as any);
    await supabaseAdmin
      .from("user_roles")
      .upsert({ user_id: userId, role: "cliente" } as any, {
        onConflict: "user_id,role",
        ignoreDuplicates: true,
      });
  }
}

function isCpf(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf)) return false;
  if (/^(\d)\1+$/.test(cpf)) return false;
  let s = 0;
  for (let i = 0; i < 9; i++) s += parseInt(cpf[i]) * (10 - i);
  let d = 11 - (s % 11);
  if (d >= 10) d = 0;
  if (d !== parseInt(cpf[9])) return false;
  s = 0;
  for (let i = 0; i < 10; i++) s += parseInt(cpf[i]) * (11 - i);
  d = 11 - (s % 11);
  if (d >= 10) d = 0;
  return d === parseInt(cpf[10]);
}
