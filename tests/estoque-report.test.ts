import { expect, test } from "bun:test";
import { calcularTotaisEstoque } from "../src/lib/estoque-report";

const produtos = [
  { estoque_atual: 10, estoque_minimo: 2, preco_custo: 3, preco_venda: 5 },
  { estoque_atual: 4, estoque_minimo: 4, preco_custo: 2.5, preco_venda: 7 },
];

test("valor em estoque a custo usa quantidade vezes preço de custo", () => {
  expect(calcularTotaisEstoque(produtos).valorCusto).toBe(40);
});

test("valor em estoque a venda usa quantidade vezes preço de venda", () => {
  expect(calcularTotaisEstoque(produtos).valor).toBe(78);
});

test("preserva a contagem de produtos no mínimo", () => {
  expect(calcularTotaisEstoque(produtos).abaixo).toBe(1);
});