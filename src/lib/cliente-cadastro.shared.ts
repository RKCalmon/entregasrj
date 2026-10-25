import { z } from "zod";
import { onlyDigits } from "./validators";

const optionalText = z.string().trim().max(300).transform(v => v || null);
const optionalPhone = z.string().transform(onlyDigits).refine(v => !v || /^\d{10,11}$/.test(v), "Informe um telefone com DDD.").transform(v => v || null);
export const cadastroClienteSchema = z.object({
  nome: z.string().trim().min(2, "Informe o nome.").max(150),
  telefone: z.string().transform(onlyDigits).refine(v => /^\d{10,11}$/.test(v), "Informe um telefone com DDD."),
  whatsapp: optionalPhone,
  email: z.string().trim().refine(v => !v || z.string().email().safeParse(v).success, "Informe um e-mail válido.").transform(v => v || null),
  cep: z.string().transform(onlyDigits).refine(v => !v || v.length === 8, "Informe um CEP válido.").transform(v => v || null),
  logradouro: optionalText, numero: optionalText, complemento: optionalText,
  bairro: optionalText, cidade: optionalText,
  uf: z.string().trim().toUpperCase().refine(v => !v || /^[A-Z]{2}$/.test(v), "Informe a UF com duas letras.").transform(v => v || null),
  ponto_referencia: optionalText,
}).strict();

export type CadastroClienteForm = { [K in keyof z.input<typeof cadastroClienteSchema>]: string };