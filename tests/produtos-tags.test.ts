import { describe, expect, test } from "bun:test";
import { filtrarProdutosDaTag } from "../src/lib/produtos-tags";

describe("produtos de cada botão de tag", () => {
  const produtos = [
    { id: "cerveja", tags: ["bebidas-sem-gelo", "lanches"] },
    { id: "refrigerante", tags: ["bebidas-geladas"] },
    { id: "lanche", tags: ["lanches"] },
    { id: "sem-vinculo", tags: [] },
  ];

  test("cada botão mostra somente os produtos vinculados à sua tag", () => {
    expect(filtrarProdutosDaTag(produtos, "bebidas-sem-gelo").map((p) => p.id)).toEqual(["cerveja"]);
    expect(filtrarProdutosDaTag(produtos, "bebidas-geladas").map((p) => p.id)).toEqual(["refrigerante"]);
  });

  test("produto vinculado a mais de uma tag aparece em todos os botões das suas tags", () => {
    expect(filtrarProdutosDaTag(produtos, "lanches").map((p) => p.id)).toEqual(["cerveja", "lanche"]);
    expect(
      filtrarProdutosDaTag(produtos, "lanches").some((p) => p.id === "cerveja"),
    ).toBe(true);
  });

  test("produtos sem tag não aparecem no catálogo de nenhum botão", () => {
    expect(filtrarProdutosDaTag(produtos, null)).toEqual([]);
    expect(filtrarProdutosDaTag(produtos, "inexistente")).toEqual([]);
    expect(filtrarProdutosDaTag(produtos, "bebidas-sem-gelo").some((p) => p.id === "sem-vinculo")).toBe(false);
  });
});
