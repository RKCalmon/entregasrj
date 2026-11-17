import { describe, expect, it } from "vitest";
import { linhasParaProdutos, numeroPlanilha } from "../src/lib/produtos-planilha";

describe("planilha de produtos", () => {
  it("lê as colunas pelo nome e deixa o código vazio para ser gerado", () => {
    const r = linhasParaProdutos([
      ["Código", "Descrição", "Categoria", "Tags", "Custo", "Venda Estoque", "Venda Loja", "Estoque"],
      ["", "Cerveja", "Bebidas", "Gelada; Sem gelo", 3, "R$ 5,50", 7, 24],
      ["", "", "", "", "", "", "", ""],
    ]);
    expect(r).toEqual([{ codigo: "", descricao: "Cerveja", categoria: "Bebidas", tags: "Gelada; Sem gelo", custo: 3, venda_deposito: 5.5, venda_loja: 7, estoque: 24 }]);
  });
  it("converte valores em reais", () => {
    expect(numeroPlanilha("R$ 1.234,50")).toBe(1234.5);
  });
  it("preserva o preço das planilhas anteriores à mudança de nome", () => {
    const [produto] = linhasParaProdutos([
      ["Descrição", "Venda Estabelecimento", "Venda Loja"],
      ["Cerveja", 5.5, 7],
    ]);
    expect(produto.venda_deposito).toBe(5.5);
    expect(produto.venda_loja).toBe(7);
  });
  it("exige a coluna Descrição", () => {
    expect(() => linhasParaProdutos([["Código"], ["1"]])).toThrow();
  });
});
