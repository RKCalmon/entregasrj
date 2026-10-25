/** Produtos sem vínculo não pertencem a nenhum botão do catálogo.
 * Um produto pode estar vinculado a várias tags (tabela produto_tags). */
export function filtrarProdutosDaTag<T extends { tags: readonly string[] | null }>(
  produtos: readonly T[],
  tagId: string | null | undefined,
): T[] {
  if (!tagId) return [];
  return produtos.filter((produto) => Array.isArray(produto.tags) && produto.tags.includes(tagId));
}
