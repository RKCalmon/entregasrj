import { describe, expect, test } from "bun:test";
import { correctionTotals, saleCorrectionSchema, movementCorrectionSchema } from "../src/lib/cash-correction-rules";

const sale = { itens: [{ produto_id: "00000000-0000-4000-8000-000000000001", quantidade: 3, preco_unitario: 15 }], cliente_id: null, forma_pagamento: "dinheiro" as const, desconto: 5, taxa_entrega: 10, servico: true, valor_recebido: 100, observacoes: "" };
describe("Correções integradas no caixa", () => {
  test("recalcula itens, desconto, entrega e serviço", () => {
    expect(correctionTotals(sale)).toEqual({ subtotal: 45, total: 50, servico: 5, pagar: 55 });
  });
  test("fiado exige cliente", () => {
    expect(saleCorrectionSchema.safeParse({ ...sale, forma_pagamento: "fiado" }).success).toBe(false);
  });
  test("quantidades devem ser positivas", () => {
    expect(saleCorrectionSchema.safeParse({ ...sale, itens: [{ ...sale.itens[0], quantidade: 0 }] }).success).toBe(false);
  });
  test("não permite corrigir venda com total zerado", () => {
    expect(saleCorrectionSchema.safeParse({ ...sale, desconto: 55 }).success).toBe(false);
  });
  test("movimento de venda não pode ser editado como movimento avulso", () => {
    expect(movementCorrectionSchema.safeParse({ tipo: "venda", valor: 10, descricao: "" }).success).toBe(false);
  });
});