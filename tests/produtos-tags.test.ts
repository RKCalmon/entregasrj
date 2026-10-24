import { describe, expect, test } from "bun:test";
import { filtrarProdutosDaTag } from "../src/lib/produtos-tags";

describe("produtos de cada botão de tag", () => {
  const produtos = [
    { id: "cerveja", tag_id: "bebidas-sem-gelo" },
    { id: "refrigerante", tag_id: "bebidas-geladas" },
    { id: "lanche", tag_id: "lanches" },
    { id: "sem-vinculo", tag_id: null },
  ];

  test("cada botão mostra somente os produtos vinculados à sua tag", () => {
    expect(filtrarProdutosDaTag(produtos, "bebidas-sem-gelo").map((p) => p.id)).toEqual(["cerveja"]);
    expect(filtrarProdutosDaTag(produtos, "bebidas-geladas").map((p) => p.id)).toEqual(["refrigerante"]);
    expect(filtrarProdutosDaTag(produtos, "lanches").map((p) => p.id)).toEqual(["lanche"]);
  });

  test("produtos sem tag não aparecem no catálogo de nenhum botão", () => {
    expect(filtrarProdutosDaTag(produtos, null)).toEqual([]);
    expect(filtrarProdutosDaTag(produtos, "inexistente")).toEqual([]);
    expect(filtrarProdutosDaTag(produtos, "lanches").some((p) => p.id === "sem-vinculo")).toBe(false);
  });
});