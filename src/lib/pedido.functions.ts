import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { enderecoPedidoSchema, itensPedidoSchema } from "./pedido.shared";

/**
 * Pedido do usuário logado (cliente, ou funcionário/entregador pedindo para si) e os dados que
 * a tela do pedido e "Meus dados" mostram dele. Tudo pela loja informada (R31), autorizado por
 * nivel_usuario(conta, loja), e com quem pede escolhido pela mesma regra no servidor (R30).
 */

const lojaSchema = z.object({ depositoId: z.string().uuid() });

/**
 * O navegador não grava pedidos_app nem notificacoes: as conferências do pedido pelo link
 * (loja, permissão, disponibilidade, preço, adicionais) e a taxa calculada no servidor valem
 * aqui também. Com a taxa diferente da que o cliente viu, volta { ok:false, taxaMudou } (R27).
 */
export const enviarPedidoCliente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      // Loja do carrinho na tela (R31): o pedido é dela, e ela vira a loja ativa.
      depositoId: z.string().uuid(),
      // Endereço salvo ("principal" ou id de cliente_enderecos) OU endereço novo completo.
      enderecoId: z.string().min(1).max(64).optional(),
      endereco: enderecoPedidoSchema.optional(),
      // Cliente com endereço novo: salvar na lista dele depois do pedido.
      salvarEndereco: z.object({ rotulo: z.string().max(120).nullable() }).nullable().optional(),
      itens: itensPedidoSchema,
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

/** Quem pede na loja (R30) e os endereços dele, para a tela do pedido. */
export const meuSolicitantePedidoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(lojaSchema)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { meuSolicitantePedido } = await import("./pedido.server");
    return meuSolicitantePedido(supabaseAdmin, context.userId, data.depositoId);
  });

/**
 * O próprio cadastro de equipe na loja ("Meus dados" de quem não é cliente, ex.: entregador).
 * Desde 0051 só o gerente lê funcionarios pela sessão; os outros leem o próprio por aqui.
 */
export const meuCadastroDeEquipeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(lojaSchema)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { meuCadastroDeEquipe } = await import("./pedido.server");
    return meuCadastroDeEquipe(supabaseAdmin, context.userId, data.depositoId);
  });

/**
 * "Meus dados" na loja: o cadastro ligado à conta, pela mesma regra da tela do pedido (cliente
 * que pode pedir, senão o funcionário ativo, senão o próprio cadastro de cliente).
 */
export const meusDadosFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(lojaSchema)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { meusDadosNaLoja } = await import("./pedido.server");
    return meusDadosNaLoja(supabaseAdmin, context.userId, data.depositoId);
  });
