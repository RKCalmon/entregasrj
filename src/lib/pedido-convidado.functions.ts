import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { enderecoPedidoSchema, itensPedidoSchema } from "./pedido.shared";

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

export const enviarPedidoConvidado = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      slug: z.string().min(1).max(80),
      celular: celularSchema,
      // Endereço salvo (identificador devolvido por identificarCelularPedido) OU endereço novo completo.
      enderecoId: z.string().min(1).max(64).optional(),
      endereco: enderecoPedidoSchema.optional(),
      itens: itensPedidoSchema,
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
    const { cabecalhosDaRequisicao } = await import("./limite-consulta.server");
    const { enviarPedidoConvidadoComLimite } = await import("./pedido-convidado.server");
    const { comPrecoMudou } = await import("./pedido.server");
    // R24: a taxa é calculada no servidor; taxa_entrega do navegador é ignorada.
    // I3: 10/min por IP e 5/min por celular, antes de qualquer consulta ou geocodificação.
    // "O preço mudou" volta com o preço do banco ({ ok:false, precoMudou }), como a taxa (R27).
    const cabecalhos = await cabecalhosDaRequisicao();
    return comPrecoMudou(() => enviarPedidoConvidadoComLimite(supabaseAdmin, cabecalhos, data));
  });
