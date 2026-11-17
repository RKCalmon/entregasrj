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
        const email = emailDeIdentificador(row.cpf || row.telefone || row.whatsapp || digits, row.cpf ? 'cpf' : 'telefone');
        let query = supabaseAdmin.from("profiles").select("email, cpf");
        query = row.portal_usuario_id ? query.eq("id", row.portal_usuario_id) : query.eq("email", email);
        const { data: profile } = await query.maybeSingle();
        return profile?.email ? { ...row, email_acesso: profile.email } : row;
      }));
      const equipeResolvida = await Promise.all((equipe ?? []).map(async row => {
        let q = supabaseAdmin.from('profiles').select('email');
        q = row.user_id ? q.eq('id', row.user_id) : q.eq('cpf', row.cpf);
        const { data: profile, error: profileError } = await q.maybeSingle();
        if (profileError) throw new Error('Não foi possível consultar o acesso da equipe.');
        return profile?.email ? { ...row, email_acesso: profile.email } : row;
      }));
      const candidatos = mapearCandidatos([...equipeResolvida, ...resolvedRows]);
      if (candidatos.length === 0) throw new Error("Celular não encontrado.");
      // Login must never create accounts or assign a shared password.
      if (candidatos.length === 1 && !candidatos[0].email) {
        throw new Error("Seu cadastro ainda não possui acesso ao sistema. Peça ao estabelecimento para criar seu acesso com uma senha provisória.");
      }
      if (candidatos.length === 1) return { email: candidatos[0].email || emailDeIdentificador(candidatos[0].identificador, candidatos[0].tipo) };
      return { candidatos };
    }

    throw new Error("CPF ou celular inválido.");
  });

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
