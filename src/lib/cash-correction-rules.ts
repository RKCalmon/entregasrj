import { z } from "zod";
import { calcularTotaisVenda } from "./venda-totais.shared";

export const correctionTargetSchema = z.object({
  kind: z.enum(["venda", "movimento"]),
  id: z.string().uuid(),
  action: z.enum(["editar", "excluir", "reabrir"]),
});
export type CorrectionTarget = z.infer<typeof correctionTargetSchema>;
/** Partes do pagamento no formato de finalizar_venda (0059): "recebido" só no dinheiro. */
export const correctionPaymentSchema = z.object({
  forma: z.enum(["dinheiro", "pix", "debito", "credito", "fiado"]),
  valor: z.number().finite().positive(),
  recebido: z.number().finite().positive().optional(),
});
/**
 * Item da correção. Com item_id (linha da venda), o banco copia o retrato, a embalagem e as unidades
 * da linha e ignora escolhas/embalagem_id daqui; sem item_id, o retrato sai de item_preco_calcular.
 * O preço unitário é o do gerente nos dois casos.
 */
export const saleCorrectionItemSchema = z.object({
  item_id: z.string().uuid().optional(),
  produto_id: z.string().uuid(),
  quantidade: z.number().finite().positive(),
  preco_unitario: z.number().finite().nonnegative(),
  modo_preco: z.enum(["deposito", "loja"]).optional(),
  escolhas: z.array(z.object({ opcao_id: z.string().uuid(), quantidade: z.number().int().min(1).max(1000) })).optional(),
  embalagem_id: z.string().uuid().nullable().optional(),
  observacao: z.string().max(140, "Observação muito longa (máximo 140 letras).").nullable().optional(),
});
export const saleCorrectionSchema = z.object({
  itens: z.array(saleCorrectionItemSchema).min(1),
  cliente_id: z.string().uuid().nullable(),
  pagamentos: z.array(correctionPaymentSchema).min(1),
  desconto: z.number().finite().nonnegative(),
  taxa_entrega: z.number().finite().nonnegative(),
  servico: z.boolean(),
  observacoes: z.string().max(2000),
}).superRefine((sale, ctx) => {
  if (sale.pagamentos.some((p) => p.forma === "fiado") && !sale.cliente_id) ctx.addIssue({ code: "custom", message: "Selecione o cliente para a venda no fiado." });
  if (sale.itens.reduce((sum, item) => sum + item.quantidade * item.preco_unitario, 0) - sale.desconto + sale.taxa_entrega <= 0) ctx.addIssue({ code: "custom", message: "O total da venda deve ser maior que zero." });
});
export type SaleCorrection = z.infer<typeof saleCorrectionSchema>;
export const movementCorrectionSchema = z.object({
  tipo: z.enum(["entrada", "saida", "sangria", "suprimento"]),
  valor: z.number().finite().positive(),
  descricao: z.string().max(2000),
});

/**
 * Pré-visualização dos totais da correção, pela mesma conta de calcularTotaisVenda. Quem vale é o
 * total do banco (venda_calcular). Sem o tipo da venda, o serviço marcado indica mesa; senão, a
 * taxa de entrega conta (no balcão ela é zero).
 */
export function correctionTotals(
  sale: Pick<SaleCorrection, "itens" | "desconto" | "taxa_entrega" | "servico">,
  tipo?: "balcao" | "mesa" | "entrega",
) {
  const t = calcularTotaisVenda({
    subtotal: sale.itens.reduce((sum, item) => sum + item.quantidade * item.preco_unitario, 0),
    desconto: sale.desconto,
    taxaEntrega: sale.taxa_entrega,
    cobrarServico: sale.servico,
    tipo: tipo ?? (sale.servico ? "mesa" : "entrega"),
  });
  return { subtotal: t.subtotal, desconto: t.desconto, taxaServico: t.taxaServico, total: t.total };
}

/**
 * Produtos que a correção oferece numa linha: só os ativos, com preço e sem grupo de opções, porque
 * a linha nova vai sem escolhas e item_preco_calcular recusaria os outros. Os com opções mudam pelo
 * "Voltar" da venda. O produto atual da linha fica na lista dela, para o nome aparecer.
 */
export function produtosDaCorrecao<P extends { id: string; preco_venda: number | string | null; ativo: boolean }>(
  produtos: P[], comOpcoes: ReadonlySet<string>, atual?: string): P[] {
  return produtos.filter((p) => p.id === atual
    || (p.ativo && Number(p.preco_venda ?? 0) > 0 && !comOpcoes.has(p.id)));
}

/**
 * O lápis de correção na lista de Entregas: só para a venda finalizada do caixa aberto agora
 * (caixa_corrigir_autorizado recusa a venda de caixa fechado).
 */
export function podeCorrigirVendaDaEntrega(venda: { status?: string | null; sessao_caixa_id?: string | null } | null | undefined,
                                          caixaAbertoId: string | null | undefined): boolean {
  return !!venda && venda.status === "finalizada" && !!caixaAbertoId && venda.sessao_caixa_id === caixaAbertoId;
}
