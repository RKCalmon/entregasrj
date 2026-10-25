import { z } from "zod";

export const correctionTargetSchema = z.object({
  kind: z.enum(["venda", "movimento"]),
  id: z.string().uuid(),
  action: z.enum(["editar", "excluir", "reabrir"]),
});
export type CorrectionTarget = z.infer<typeof correctionTargetSchema>;
export const saleCorrectionSchema = z.object({
  itens: z.array(z.object({ produto_id: z.string().uuid(), quantidade: z.number().finite().positive(), preco_unitario: z.number().finite().nonnegative() })).min(1),
  cliente_id: z.string().uuid().nullable(),
  forma_pagamento: z.enum(["dinheiro", "pix", "debito", "credito", "fiado"]),
  desconto: z.number().finite().nonnegative(),
  taxa_entrega: z.number().finite().nonnegative(),
  servico: z.boolean(),
  valor_recebido: z.number().finite().nonnegative().nullable(),
  observacoes: z.string().max(2000),
}).superRefine((sale, ctx) => {
  if (sale.forma_pagamento === "fiado" && !sale.cliente_id) ctx.addIssue({ code: "custom", message: "Selecione o cliente para a venda no fiado." });
  if (sale.itens.reduce((sum, item) => sum + item.quantidade * item.preco_unitario, 0) - sale.desconto + sale.taxa_entrega <= 0) ctx.addIssue({ code: "custom", message: "O total da venda deve ser maior que zero." });
});
export type SaleCorrection = z.infer<typeof saleCorrectionSchema>;
export const movementCorrectionSchema = z.object({
  tipo: z.enum(["entrada", "saida", "sangria", "suprimento"]),
  valor: z.number().finite().positive(),
  descricao: z.string().max(2000),
});
export function correctionTotals(sale: SaleCorrection) {
  const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const subtotal = round(sale.itens.reduce((sum, item) => sum + item.quantidade * item.preco_unitario, 0));
  const total = round(subtotal - sale.desconto + sale.taxa_entrega);
  const servico = sale.servico ? round(total * 0.1) : 0;
  return { subtotal, total, servico, pagar: round(total + servico) };
}