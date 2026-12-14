import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { senhaCadastroSchema } from "./cadastro-senha";

export const verificarTelefoneCadastro = createServerFn({ method: "POST" })
  .inputValidator(z.object({ slug: z.string().min(1).max(80), telefone: z.string().regex(/^\d{10,11}$/) }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { cabecalhosDaRequisicao } = await import("./limite-consulta.server");
    const { verificarTelefonePublico } = await import("./pedido-convidado.server");
    // Busca pública por telefone: 10/min por IP e 5/min por telefone.
    return verificarTelefonePublico(supabaseAdmin, await cabecalhosDaRequisicao(), data.slug, data.telefone);
  });

/**
 * Auto-cadastro público de cliente (a partir da tela de login).
 * Não requer autenticação. Cria registro em `clientes`, conta de auth
 * com a senha escolhida pelo cliente e uma notificação para a equipe.
 * CPF é opcional para clientes — quem não informa CPF entra com o celular.
 * O corpo mora em cadastrarClientePublicoNoServidor (cadastro-publico.server.ts).
 */
export const cadastrarClientePublico = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      nome: z.string().min(2),
      senha: senhaCadastroSchema,
      cpf: z.string().regex(/^\d{11}$/, "CPF deve ter 11 dígitos").optional().or(z.literal("")),
      telefone: z.string().optional(),
      whatsapp: z.string().optional(),
      email: z.string().email().optional().or(z.literal("")),
      cep: z.string().optional(),
      logradouro: z.string().optional(),
      numero: z.string().optional(),
      complemento: z.string().optional(),
      bairro: z.string().optional(),
      cidade: z.string().optional(),
      uf: z.string().optional(),
      ponto_referencia: z.string().optional(),
      deposito_slug: z.string().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { cabecalhosDaRequisicao } = await import("./limite-consulta.server");
    const { cadastrarClientePublicoNoServidor } = await import("./cadastro-publico.server");
    return cadastrarClientePublicoNoServidor(supabaseAdmin, await cabecalhosDaRequisicao(), data);
  });
