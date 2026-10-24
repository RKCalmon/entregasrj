/** Produtos sem vínculo não pertencem a nenhum botão do catálogo. */
export function filtrarProdutosDaTag<T extends { tag_id: string | null }>(
  produtos: readonly T[],
  tagId: string | null | undefined,
): T[] {
  if (!tagId) return [];
  return produtos.filter((produto) => produto.tag_id === tagId);
}