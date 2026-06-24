import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/**
 * Resolve um identificador de login (CPF ou celular) para o e-mail sintético
 * usado pela conta de auth. CPF: usa direto. Celular: só funciona para clientes
 * (busca em `clientes` por telefone/whatsapp e exige CPF cadastrado).
 */
export const resolverLoginIdentificador = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({ identificador: z.string().min(1) }),
  )
  .handler(async ({ data }) => {
    const digits = (data.identificador || "").replace(/\D/g, "");
    if (!digits) throw new Error("Informe seu CPF ou celular.");

    if (digits.length === 11 && isCpf(digits)) {
      return { email: `${digits}@gestao.local` };
    }

    if (digits.length === 10 || digits.length === 11) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: rows, error } = await supabaseAdmin
        .from("clientes")
        .select("cpf")
        .or(`telefone.eq.${digits},whatsapp.eq.${digits}`)
        .limit(2);
      if (error) throw new Error(error.message);
      const validos = (rows ?? []).filter((r: any) => r.cpf);
      if (valos_zero(valos := validos)) throw new Error("Celular não encontrado.");
      if (validos.length > 1) throw new Error("Mais de um cadastro com esse celular. Use seu CPF.");
      return { email: `${validos[0].cpf}@gestao.local` };
    }

    throw new Error("CPF ou celular inválido.");
  });

// pequeno helper inline para checar CPF (mesmo algoritmo do client)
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

function valos_zero(arr: any[]) { return arr.length === 0; }
