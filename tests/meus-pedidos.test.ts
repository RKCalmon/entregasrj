import { describe, expect, test } from "bun:test";
import { pedidoVisivel, pedidosDoHistorico, totalExibidoPedido } from "../src/lib/meus-pedidos";
import { linhasMassa, retratoMassa } from "./escolhas-fixtures";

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
describe("histórico pela função cliente_historico (Task 8)", () => {
  const linha = {
    id: "v1", numero: 136, tipo: "entrega", status: "aberta", total: 0, taxa_entrega: 5, taxa_servico: 0, desconto: 0,
    forma_pagamento: "pix", finalizada_em: null, created_at: "2026-12-14T10:00:00Z",
    itens: [{ descricao: "Água", quantidade: 2, preco_unitario: 10, observacoes: "(sem gelo)" }],
    entrega: { id: "e1", status: "em_rota", entregador_primeiro_nome: "Bruno" },
  };
  test("mantém o formato que a tela usa: itens com produto.descricao e entrega com entregador.nome", () => {
    const [p] = pedidosDoHistorico([linha]);
    expect(p).toMatchObject({ id: "v1", numero: 136, tipo: "entrega", status: "aberta", forma_pagamento: "pix" });
    expect(p.itens).toEqual([{ quantidade: 2, preco_unitario: 10, observacoes: "(sem gelo)", escolhas: null,
      linhas: ["OBS: (sem gelo)"], produto: { descricao: "Água" } }]);
    expect(p.entrega).toEqual({ id: "e1", status: "em_rota", entregador: { nome: "Bruno" } });
    // Venda aberta (em rota) aparece, com o total calculado dos itens e da taxa.
    expect(totalExibidoPedido(p)).toBe(25);
  });
  test("sem entrega ou sem entregador; rascunho vazio some; resposta inválida vira lista vazia", () => {
    const [p] = pedidosDoHistorico([{ ...linha, status: "finalizada", total: 30, entrega: { id: "e2", status: "pendente", entregador_primeiro_nome: null } }]);
    expect(p.entrega).toEqual({ id: "e2", status: "pendente", entregador: null });
    expect(pedidosDoHistorico([{ ...linha, total: 0, itens: [], entrega: null }])).toEqual([]);
    expect(pedidosDoHistorico(null)).toEqual([]);
  });
});

describe("escolhas em Meus pedidos (Task 8)", () => {
  test("um item com escolhas mostra as linhas, e o total não muda", () => {
    const linha = {
      id: "v2", numero: 140, tipo: "balcao", status: "aberta", total: 0, taxa_entrega: 0, taxa_servico: 0, desconto: 0,
      forma_pagamento: null, finalizada_em: null, created_at: "2026-12-14T11:00:00Z",
      itens: [{ descricao: "Monte sua massa", quantidade: 2, preco_unitario: 39.9, observacoes: "sem cebola", escolhas: retratoMassa }],
      entrega: null,
    };
    const [p] = pedidosDoHistorico([linha]);
    expect(p.itens[0].escolhas).toEqual(retratoMassa);
    expect(p.itens[0].linhas).toEqual(linhasMassa);
    expect(totalExibidoPedido(p)).toBe(79.8);
    expect(totalExibidoPedido(pedidosDoHistorico([{ ...linha, status: "finalizada", total: 79.8 }])[0])).toBe(79.8);
  });
});
