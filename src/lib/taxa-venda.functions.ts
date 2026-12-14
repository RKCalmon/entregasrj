import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { exigirNivel } from "./acesso.server";
import { taxaDaVendaEntrega } from "./taxa-venda.server";
import type { ConfigTaxaEndereco } from "./taxa-entrega-endereco";

const MSG_VENDA = "Venda de entrega não encontrada neste estabelecimento.";
const COLUNAS_CONFIG =
  "taxa_entrega_padrao, distancia_maxima_km, faixa_1_km, faixa_1_taxa, faixa_2_km, faixa_2_taxa, faixa_3_km, faixa_3_taxa, cep, logradouro, numero, bairro, cidade, uf";

// TODO(tipos do Lovable): venda_gravar_taxa_calculada (0058) entra nos tipos gerados na regeneração.
type RpcTaxa = {
  rpc: (fn: "venda_gravar_taxa_calculada", args: { _venda: string; _taxa: number; _calculada: boolean }) =>
    PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

/**
 * Taxa da entrega da equipe, calculada no servidor pelas faixas da loja e o endereço gravado na
 * entrega da venda (mesma regra do R24). O navegador só manda o id da venda; a taxa calculada
 * é gravada por venda_gravar_taxa_calculada, que só o service_role executa.
 */
export const calcularTaxaEntregaVenda = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ vendaId: z.string().uuid() }))
  .handler(async ({ data, context }): Promise<{ taxa: number; calculada: boolean }> => {
    const { depositoId } = await exigirNivel(context.supabase, "equipe", context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: venda, error: vendaError } = await supabaseAdmin.from("vendas").select("id")
      .eq("id", data.vendaId).eq("deposito_id", depositoId).eq("status", "aberta").eq("tipo", "entrega").maybeSingle();
    if (vendaError) throw new Error("Não foi possível conferir a venda. Tente novamente.");
    if (!venda) throw new Error(MSG_VENDA);
    const { data: entrega, error: entregaError } = await supabaseAdmin.from("entregas")
      .select("cep, logradouro, numero, complemento, bairro, cidade, uf")
      .eq("venda_id", venda.id).eq("deposito_id", depositoId).maybeSingle();
    if (entregaError) throw new Error("Não foi possível conferir o endereço da entrega. Tente novamente.");
    if (!entrega) throw new Error("Confirme o endereço de entrega.");
    const { data: cfg, error: cfgError } = await supabaseAdmin.from("empresa_config").select(COLUNAS_CONFIG)
      .eq("deposito_id", depositoId).maybeSingle();
    if (cfgError) throw new Error("Não foi possível confirmar a taxa de entrega. Tente novamente.");
    const resultado = await taxaDaVendaEntrega((cfg ?? {}) as ConfigTaxaEndereco, entrega);
    const { error } = await (supabaseAdmin as unknown as RpcTaxa).rpc("venda_gravar_taxa_calculada", {
      _venda: venda.id, _taxa: resultado.taxa, _calculada: resultado.calculada,
    });
    // As mensagens da função são em português e seguras para exibir.
    if (error) throw new Error(error.message);
    return resultado;
  });
