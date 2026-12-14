import { describe, expect, test } from "bun:test";
import { adicionarForma, calcularTotaisVenda, dividirEmPartes, partesParaRpc, resumoPagamentos } from "../src/lib/venda-totais.shared";

describe("calcularTotaisVenda", () => {
  test("mesa com 10%: 65 + 6,50 = 71,50", () => {
    expect(calcularTotaisVenda({ subtotal: 65, desconto: 0, taxaEntrega: 0, cobrarServico: true, tipo: "mesa" }))
      .toMatchObject({ taxaServico: 6.5, total: 71.5 });
  });
  test("balcão não cobra serviço", () => {
    expect(calcularTotaisVenda({ subtotal: 65, desconto: 0, taxaEntrega: 0, cobrarServico: true, tipo: "balcao" }).taxaServico).toBe(0);
  });
  test("serviço de 33,35 arredonda meio para cima (3,34)", () => {
    expect(calcularTotaisVenda({ subtotal: 33.35, desconto: 0, taxaEntrega: 0, cobrarServico: true, tipo: "mesa" }).taxaServico).toBe(3.34);
  });
  test("serviço sobre o subtotal menos o desconto", () => {
    expect(calcularTotaisVenda({ subtotal: 100, desconto: 10, taxaEntrega: 0, cobrarServico: true, tipo: "mesa" }).taxaServico).toBe(9);
  });
  test("entrega soma a taxa de entrega", () => {
    expect(calcularTotaisVenda({ subtotal: 51, desconto: 1, taxaEntrega: 8, cobrarServico: false, tipo: "entrega" }).total).toBe(58);
  });
});

describe("dividirEmPartes", () => {
  test("diferença de centavos na última parte", () => {
    expect(dividirEmPartes(71.5, 3)).toEqual([23.83, 23.83, 23.84]);
  });
  test("partes iguais quando dá certo", () => {
    expect(dividirEmPartes(10, 4)).toEqual([2.5, 2.5, 2.5, 2.5]);
  });
});

describe("adicionarForma", () => {
  test("sem partes, a nova recebe o total", () => {
    expect(adicionarForma([], "pix", 51)).toEqual([{ forma: "pix", valor: 51 }]);
  });
  test("com falta, a nova parte recebe o que falta", () => {
    expect(adicionarForma([{ forma: "pix", valor: 20 }], "dinheiro", 51)[1]?.valor).toBe(31);
  });
  test("sem falta, divide a última parte ao meio", () => {
    expect(adicionarForma([{ forma: "pix", valor: 51 }], "dinheiro", 51)).toEqual([
      { forma: "pix", valor: 25.5 },
      { forma: "dinheiro", valor: 25.5 },
    ]);
  });
  test("o centavo a mais fica na nova parte", () => {
    expect(adicionarForma([{ forma: "pix", valor: 0.51 }], "debito", 0.51)).toEqual([
      { forma: "pix", valor: 0.25 },
      { forma: "debito", valor: 0.26 },
    ]);
  });
});

describe("resumoPagamentos", () => {
  test("pago, falta e troco da parte em dinheiro", () => {
    expect(resumoPagamentos([{ forma: "pix", valor: 20 }, { forma: "dinheiro", valor: 31, recebido: 50 }], 51))
      .toEqual({ pago: 51, falta: 0, troco: 19 });
  });
  test("mostra o que falta", () => {
    expect(resumoPagamentos([{ forma: "pix", valor: 20 }], 51)).toEqual({ pago: 20, falta: 31, troco: 0 });
  });
});

describe("partesParaRpc", () => {
  test("recebido só vai na parte em dinheiro", () => {
    expect(partesParaRpc([{ forma: "dinheiro", valor: 31, recebido: 50 }, { forma: "pix", valor: 20, recebido: 30 }, { forma: "dinheiro", valor: 5, recebido: null }]))
      .toEqual([{ forma: "dinheiro", valor: 31, recebido: 50 }, { forma: "pix", valor: 20 }, { forma: "dinheiro", valor: 5 }]);
  });
});
