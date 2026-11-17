import { expect, test } from "bun:test";
import { calcularTotaisEstoque } from "../src/lib/estoque-report";

const produtos = [
  { estoque_atual: 10, estoque_minimo: 2, preco_custo: 3, preco_venda: 5, preco_loja: 8 },
  { estoque_atual: 4, estoque_minimo: 4, preco_custo: 2.5, preco_venda: 7, preco_loja: 9 },
];

test("valor em estoque a custo usa quantidade vezes preço de custo", () => {
  expect(calcularTotaisEstoque(produtos).valorCusto).toBe(40);
});

test("valor em estoque a venda estoque usa quantidade vezes preço de venda estoque", () => {
  expect(calcularTotaisEstoque(produtos).valorEstoque).toBe(78);
});

test("valor em estoque a venda loja usa quantidade vezes preço de venda loja", () => {
  expect(calcularTotaisEstoque(produtos).valorLoja).toBe(116);
});

test("preserva a contagem de produtos no mínimo", () => {
  expect(calcularTotaisEstoque(produtos).abaixo).toBe(1);
});