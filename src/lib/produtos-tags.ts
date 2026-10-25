/** Produtos sem vínculo não pertencem a nenhum botão do catálogo.
 * Um produto pode estar vinculado a várias tags (tabela produto_tags). */
export function filtrarProdutosDaTag<T extends { tags: readonly string[] | null }>(
  produtos: readonly T[],
  tagId: string | null | undefined,
): T[] {
  if (!tagId) return [];
  return produtos.filter((produto) => Array.isArray(produto.tags) && produto.tags.includes(tagId));
}

/** Tela do catálogo que deve aparecer ao tocar no botão de uma tag. */
export type VistaCatalogo =
  | { kind: "categorias" }
  | { kind: "subcategorias"; categoriaId: string }
  | { kind: "produtos"; categoriaId: string; subcategoriaId: string | null };

/**
 * Quando a tag está vinculada a uma única categoria, o botão da categoria é
 * pulado: abre direto as subcategorias ou os produtos dessa categoria.
 */
export function decisaoDeAberturaDaTag<
  T extends {
    tags: readonly string[] | null;
    categoria_id: string | null;
    subcategoria_id: string | null;
  },
>(
  produtos: readonly T[],
  categorias: readonly { id: string; nome: string }[],
  subcategorias: readonly { id: string; nome: string; categoria_id: string }[],
  tagId: string,
): VistaCatalogo {
  const daTag = filtrarProdutosDaTag(produtos, tagId);
  const idsComProdutos = new Set(daTag.map((p) => p.categoria_id).filter(Boolean) as string[]);
  const categoriasDaTag = categorias.filter((c) => idsComProdutos.has(c.id));
  if (categoriasDaTag.length !== 1) return { kind: "categorias" };

  const categoriaId = categoriasDaTag[0].id;
  const daCategoria = daTag.filter((p) => p.categoria_id === categoriaId);
  const idsSubComProdutos = new Set(
    daCategoria.map((p) => p.subcategoria_id).filter(Boolean) as string[],
  );
  const subs = subcategorias.filter(
    (s) => s.categoria_id === categoriaId && idsSubComProdutos.has(s.id),
  );
  const semSub = daCategoria.filter((p) => !p.subcategoria_id).length;

  if (subs.length === 0) return { kind: "produtos", categoriaId, subcategoriaId: null };
  if (semSub === 0 && subs.length === 1) {
    return { kind: "produtos", categoriaId, subcategoriaId: subs[0].id };
  }
  return { kind: "subcategorias", categoriaId };
}
