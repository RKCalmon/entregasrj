import { describe, expect, test } from "bun:test";
import { correctionTotals, podeCorrigirVendaDaEntrega, saleCorrectionSchema, movementCorrectionSchema, produtosDaCorrecao } from "../src/lib/cash-correction-rules";

const sale = {
  itens: [{ produto_id: "00000000-0000-4000-8000-000000000001", quantidade: 3, preco_unitario: 15 }],
  cliente_id: null,
  pagamentos: [{ forma: "dinheiro" as const, valor: 50, recebido: 100 }],
  desconto: 5,
  taxa_entrega: 10,
  servico: false,
  observacoes: "",
};
describe("Correções integradas no caixa", () => {
  test("total da mesa com serviço: 65 + 10% = 71,50 (mesma conta de calcularTotaisVenda)", () => {
    expect(correctionTotals({ ...sale, itens: [{ ...sale.itens[0], quantidade: 1, preco_unitario: 65 }], desconto: 0, taxa_entrega: 0, servico: true }).total).toBe(71.5);
  });
  test("recalcula itens, desconto e entrega", () => {
    expect(correctionTotals(sale, "entrega")).toEqual({ subtotal: 45, desconto: 5, taxaServico: 0, total: 50 });
  });
  test("serviço é 10% de (subtotal − desconto), só em mesa", () => {
    expect(correctionTotals({ ...sale, taxa_entrega: 0, servico: true }, "mesa")).toEqual({ subtotal: 45, desconto: 5, taxaServico: 4, total: 44 });
  });
  test("pagamentos: recusa lista vazia e aceita duas partes", () => {
    expect(saleCorrectionSchema.safeParse({ ...sale, pagamentos: [] }).success).toBe(false);
    expect(saleCorrectionSchema.safeParse({ ...sale, pagamentos: [{ forma: "pix", valor: 20 }, { forma: "dinheiro", valor: 30, recebido: 50 }] }).success).toBe(true);
  });
  test("fiado exige cliente", () => {
    const r = saleCorrectionSchema.safeParse({ ...sale, pagamentos: [{ forma: "fiado", valor: 50 }] });
    expect(r.success).toBe(false);
    expect(r.success ? "" : r.error.issues[0]?.message).toBe("Selecione o cliente para a venda no fiado.");
  });
  test("quantidades devem ser positivas", () => {
    expect(saleCorrectionSchema.safeParse({ ...sale, itens: [{ ...sale.itens[0], quantidade: 0 }] }).success).toBe(false);
  });
  test("não permite corrigir venda com total zerado", () => {
    expect(saleCorrectionSchema.safeParse({ ...sale, desconto: 55 }).success).toBe(false);
  });
  test("item com item_id, escolhas, embalagem e observação é aceito e mantido", () => {
    const item = {
      ...sale.itens[0], item_id: "00000000-0000-4000-8000-0000000000a1",
      escolhas: [{ opcao_id: "00000000-0000-4000-8000-0000000000b1", quantidade: 1 }],
      embalagem_id: "00000000-0000-4000-8000-0000000000c1", observacao: "sem cebola",
    };
    const r = saleCorrectionSchema.safeParse({ ...sale, itens: [item] });
    expect(r.success).toBe(true);
    expect(r.success ? r.data.itens[0] : null).toEqual(item);
  });
  test("item sem item_id continua aceito, e observação vazia ou nula também", () => {
    expect(saleCorrectionSchema.safeParse({ ...sale, itens: [{ ...sale.itens[0], embalagem_id: null, observacao: null }] }).success).toBe(true);
  });
  test("recusa observação do item com 141 letras e item_id que não é uuid", () => {
    expect(saleCorrectionSchema.safeParse({ ...sale, itens: [{ ...sale.itens[0], observacao: "a".repeat(141) }] }).success).toBe(false);
    expect(saleCorrectionSchema.safeParse({ ...sale, itens: [{ ...sale.itens[0], observacao: "a".repeat(140) }] }).success).toBe(true);
    expect(saleCorrectionSchema.safeParse({ ...sale, itens: [{ ...sale.itens[0], item_id: "x" }] }).success).toBe(false);
  });
  test("movimento de venda não pode ser editado como movimento avulso", () => {
    expect(movementCorrectionSchema.safeParse({ tipo: "venda", valor: 10, descricao: "" }).success).toBe(false);
  });
});

describe("Produtos que a correção oferece (Bloco 3)", () => {
  const produtos = [
    { id: "agua", descricao: "Água", preco_venda: 3, ativo: true },
    { id: "massa", descricao: "Monte sua massa", preco_venda: 29.9, ativo: true },
    { id: "pizza", descricao: "Pizza", preco_venda: 0, ativo: true },
    { id: "velho", descricao: "Produto antigo", preco_venda: 5, ativo: false },
  ];
  const comOpcoes = new Set(["massa"]);
  test("só ativos, com preço e sem opções", () => {
    expect(produtosDaCorrecao(produtos, comOpcoes).map((p) => p.id)).toEqual(["agua"]);
  });
  test("o produto atual da linha continua na lista dela, para aparecer o nome", () => {
    expect(produtosDaCorrecao(produtos, comOpcoes, "massa").map((p) => p.id)).toEqual(["agua", "massa"]);
    expect(produtosDaCorrecao(produtos, comOpcoes, "velho").map((p) => p.id)).toEqual(["agua", "velho"]);
  });
});

test("lápis da entrega: só venda finalizada do caixa aberto agora", () => {
  expect(podeCorrigirVendaDaEntrega({ status: "finalizada", sessao_caixa_id: "c1" }, "c1")).toBe(true);
  expect(podeCorrigirVendaDaEntrega({ status: "finalizada", sessao_caixa_id: "c0" }, "c1")).toBe(false);
  expect(podeCorrigirVendaDaEntrega({ status: "finalizada", sessao_caixa_id: "c1" }, null)).toBe(false);
  expect(podeCorrigirVendaDaEntrega({ status: "aberta", sessao_caixa_id: "c1" }, "c1")).toBe(false);
  expect(podeCorrigirVendaDaEntrega(null, "c1")).toBe(false);
});
