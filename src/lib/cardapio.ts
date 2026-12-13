export type PrecosCardapio = 'loja' | 'estoque' | 'ambos';
export function normalizarNomeCardapio(nome: string) {
  return nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}
export function modosCardapio(precos: PrecosCardapio): Array<'loja' | 'estoque'> {
  return precos === 'ambos' ? ['loja', 'estoque'] : [precos];
}
export function caminhoDelivery(slug: string) { return `/pedidos/${slug}`; }
export interface CardapioPublico {
  nome: string; slug: string; pedidoSlug: string; logo: string | null; slogan: string | null; precos: PrecosCardapio;
  produtos: Array<{ id: string; descricao: string; categoria: string; categoriaImagem?: string | null; detalhes: string | null; imagem: string | null; loja: number | null; estoque: number | null }>;
}
