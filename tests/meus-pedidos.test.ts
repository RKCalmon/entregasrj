import { describe, expect, test } from "bun:test";
import { pedidoVisivel, totalExibidoPedido } from "../src/lib/meus-pedidos";

describe("pedido permanece visível antes da finalização", () => {
  const pedido136 = {
    status: "aberta", total: 0, taxa_entrega: 5, desconto: 0,
    itens: [15, 18, 30, 20].map(preco_unitario => ({ quantidade: 1, preco_unitario })),
    entrega: [{ status: "em_rota" }],
  };
  test("pedido #136 em rota não desaparece com total financeiro zero", () => {
    expect(pedidoVisivel(pedido136)).toBe(true);
    expect(totalExibidoPedido(pedido136)).toBe(88);
  });
  test("pedido recebido continua visível antes dos itens carregarem", () => {
    expect(pedidoVisivel({ ...pedido136, itens: [] })).toBe(true);
  });
  test("não inclui rascunho vazio sem entrega", () => {
    expect(pedidoVisivel({ status: "aberta", total: 0, itens: [], entrega: [] })).toBe(false);
  });
  test("preserva total finalizado e histórico", () => {
    expect(totalExibidoPedido({ ...pedido136, status: "finalizada", total: 90 })).toBe(90);
    expect(pedidoVisivel({ status: "finalizada", total: 27 })).toBe(true);
  });
});