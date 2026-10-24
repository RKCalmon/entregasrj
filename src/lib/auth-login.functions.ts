import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type CandidatoLogin = {
  cpf: string;
  nome: string;
  deposito_id: string;
  deposito_nome: string;
};

export type RespostaLogin = {
  email?: string;
  /** Mais de um cadastro usa este celular: a tela de login pergunta qual é o do usuário. */
  candidatos?: CandidatoLogin[];
};

/**
 * Resolve um identificador de login (CPF ou celular) para o e-mail sintético
 * usado pela conta de auth. CPF: usa direto. Celular: busca em `clientes` por
 * telefone/whatsapp. Quando o mesmo celular pertence a mais de um cadastro,
 * devolve a lista de cadastros para o usuário escolher — nunca bloqueia o acesso.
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
      const { data: rows, error } = await supabaseAdmin
        .from("clientes")
        .select("cpf, nome, deposito_id, depositos(nome)")
        .or(`telefone.eq.${digits},whatsapp.eq.${digits}`);
      if (error) throw new Error(error.message);

      const porCpf = new Map<string, CandidatoLogin>();
      for (const row of rows ?? []) {
        const cpf = String((row as any).cpf ?? "").replace(/\D/g, "");
        if (!cpf || porCpf.has(cpf)) continue;
        porCpf.set(cpf, {
          cpf,
          nome: String((row as any).nome ?? ""),
          deposito_id: String((row as any).deposito_id ?? ""),
          deposito_nome: String(((row as any).depositos as any)?.nome ?? ""),
        });
      }

      const candidatos = [...porCpf.values()];
      if (candidatos.length === 0) throw new Error("Celular não encontrado.");
      if (candidatos.length === 1) return { email: `${candidatos[0].cpf}@gestao.local` };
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
