import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Pedido pelo link do estabelecimento (entregas.net.br/pedidos/<slug>), sem login.
 * O cliente é identificado apenas pelo celular (decisão do responsável):
 * localizado no estabelecimento do link → confirma endereço e envia; não localizado →
 * cadastra-se no estabelecimento e o pedido é enviado. Preços são conferidos e a taxa é
 * calculada no servidor (pedido-convidado.server.ts).
 */

const celularSchema = z.string().regex(/^\d{10,11}$/, "Informe um celular válido (DDD + número).");

/**
 * Busca pelo celular no pedido pelo link: só o primeiro nome e os endereços resumidos
 * (rua · bairro, sem número nem complemento), cada um com um identificador opaco.
 * Limite: 10 por minuto por IP e 5 por minuto por celular.
 */
export const identificarCelularPedido = createServerFn({ method: "POST" })
  .inputValidator(z.object({ slug: z.string().min(1).max(80), celular: celularSchema }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { cabecalhosDaRequisicao, exigirLimiteDaBusca } = await import("./limite-consulta.server");
    const { depositoDoSlug, identificacaoDoCelular } = await import("./pedido-convidado.server");
    await exigirLimiteDaBusca(supabaseAdmin, await cabecalhosDaRequisicao(), data.celular, "pedido");
    const dep = await depositoDoSlug(supabaseAdmin, data.slug);
    return identificacaoDoCelular(supabaseAdmin, dep.id, data.celular);
  });

const enderecoSchema = z.object({
  cep: z.string().max(12).nullable().optional(),
  logradouro: z.string().max(200).nullable().optional(),
  numero: z.string().max(30).nullable().optional(),
  complemento: z.string().max(120).nullable().optional(),
  bairro: z.string().max(120).nullable().optional(),
  cidade: z.string().max(120).nullable().optional(),
  uf: z.string().max(2).nullable().optional(),
  ponto_referencia: z.string().max(300).nullable().optional(),
});

export const enviarPedidoConvidado = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      slug: z.string().min(1).max(80),
      celular: celularSchema,
      // Endereço salvo (identificador devolvido por identificarCelularPedido) OU endereço novo completo.
      enderecoId: z.string().min(1).max(64).optional(),
      endereco: enderecoSchema.optional(),
      itens: z.array(z.object({
        produto_id: z.string().uuid(),
        quantidade: z.number().int().min(1).max(999),
        preco: z.number().min(0),
        sem_gelo: z.boolean().optional(),
        produto_principal_id: z.string().uuid().optional(),
      })).min(1).max(100),
      // Ignorada (R24): a taxa é calculada no servidor. Aceita para não quebrar telas abertas.
      taxa_entrega: z.number().min(0).max(1000).optional(),
      // R27: a taxa mostrada ao cliente; diferente da calculada, o pedido volta com a taxa certa.
      taxa_esperada: z.number().min(0).max(1000).nullable().optional(),
      forma_pagamento: z.enum(["dinheiro", "pix", "debito", "credito"]),
      troco_para: z.number().min(0).max(100000),
    }).refine((d) => (d.enderecoId ? 1 : 0) + (d.endereco ? 1 : 0) === 1, { message: "Confirme o endereço de entrega." }),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { registrarPedidoConvidado } = await import("./pedido-convidado.server");
    // R24: a taxa é calculada no servidor; taxa_entrega do navegador é ignorada.
    return registrarPedidoConvidado(supabaseAdmin, data);
  });

const itensSchema = z.array(z.object({
  produto_id: z.string().uuid(),
  quantidade: z.number().int().min(1).max(999),
  preco: z.number().min(0),
  sem_gelo: z.boolean().optional(),
  produto_principal_id: z.string().uuid().optional(),
})).min(1).max(100);

/**
 * Pedido do usuário logado (cliente, ou funcionário/entregador pedindo para si) na loja ativa.
 * O navegador não grava mais pedidos_app nem notificacoes: as conferências do pedido pelo link
 * (loja, permissão, disponibilidade, preço, adicionais) e a taxa calculada no servidor valem
 * aqui também. Com a taxa diferente da que o cliente viu, volta { ok:false, taxaMudou } (R27).
 */
export const enviarPedidoCliente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      // Loja do carrinho na tela: precisa ser a loja ativa.
      depositoId: z.string().uuid(),
      // Endereço salvo ("principal" ou id de cliente_enderecos) OU endereço novo completo.
      enderecoId: z.string().min(1).max(64).optional(),
      endereco: enderecoSchema.optional(),
      itens: itensSchema,
      formaPagamento: z.enum(["dinheiro", "pix", "debito", "credito"]),
      trocoPara: z.number().min(0).max(100000).nullable(),
      taxaEsperada: z.number().min(0).max(1000).nullable(),
    }).refine((d) => (d.enderecoId ? 1 : 0) + (d.endereco ? 1 : 0) === 1, { message: "Confirme o endereço de entrega." }),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { registrarPedidoCliente } = await import("./pedido.server");
    return registrarPedidoCliente(supabaseAdmin, context.userId, data);
  });

/**
 * O próprio cadastro de equipe na loja ativa (portal de quem não é cliente, ex.: entregador).
 * Desde 0051 só o gerente lê funcionarios pela sessão; os outros leem o próprio por aqui.
 */
export const meuCadastroDeEquipeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { meuCadastroDeEquipe } = await import("./pedido.server");
    return meuCadastroDeEquipe(supabaseAdmin, context.userId);
  });
