import { describe, expect, test } from "bun:test";
import { filtrarProdutosDaTag, decisaoDeAberturaDaTag } from "../src/lib/produtos-tags";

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
    expect(
      filtrarProdutosDaTag(produtos, "bebidas-sem-gelo").some((p) => p.id === "sem-vinculo"),
    ).toBe(false);
  });
});

describe("abertura direta quando a tag tem uma única categoria", () => {
  const produtos = [
    { id: "longneck-1", tags: ["duas-subs"], categoria_id: "cerveja", subcategoria_id: "longneck" },
    { id: "lata-1", tags: ["duas-subs"], categoria_id: "cerveja", subcategoria_id: "lata" },
    { id: "longneck-2", tags: ["uma-sub"], categoria_id: "cerveja", subcategoria_id: "longneck" },
    { id: "refri-1", tags: ["sem-sub"], categoria_id: "refrigerante", subcategoria_id: null },
    { id: "kit-cerveja", tags: ["duas-categorias"], categoria_id: "cerveja", subcategoria_id: null },
    { id: "kit-refri", tags: ["duas-categorias"], categoria_id: "refrigerante", subcategoria_id: null },
  ];
  const categorias = [
    { id: "cerveja", nome: "Cerveja" },
    { id: "refrigerante", nome: "Refrigerante" },
  ];
  const subcategorias = [
    { id: "longneck", nome: "Longneck", categoria_id: "cerveja" },
    { id: "lata", nome: "Lata", categoria_id: "cerveja" },
  ];

  test("tag com uma categoria e várias subcategorias pula o botão da categoria", () => {
    expect(decisaoDeAberturaDaTag(produtos, categorias, subcategorias, "duas-subs")).toEqual({
      kind: "subcategorias",
      categoriaId: "cerveja",
    });
  });

  test("tag com uma categoria de subcategoria única abre os produtos direto", () => {
    expect(decisaoDeAberturaDaTag(produtos, categorias, subcategorias, "uma-sub")).toEqual({
      kind: "produtos",
      categoriaId: "cerveja",
      subcategoriaId: "longneck",
    });
  });

  test("tag com uma categoria sem subcategoria abre os produtos direto", () => {
    expect(decisaoDeAberturaDaTag(produtos, categorias, subcategorias, "sem-sub")).toEqual({
      kind: "produtos",
      categoriaId: "refrigerante",
      subcategoriaId: null,
    });
  });

  test("tag ligada a mais de uma categoria ainda mostra os botões das categorias", () => {
    expect(decisaoDeAberturaDaTag(produtos, categorias, subcategorias, "duas-categorias")).toEqual({
      kind: "categorias",
    });
  });
});
