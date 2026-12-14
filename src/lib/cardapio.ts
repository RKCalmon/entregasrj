import type { CatalogoOpcoes } from './opcoes.shared';
export type PrecosCardapio = 'loja' | 'estoque' | 'ambos';
export function normalizarNomeCardapio(nome: string) {
  return nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}
export function modosCardapio(precos: PrecosCardapio): Array<'loja' | 'estoque'> {
  return precos === 'ambos' ? ['loja', 'estoque'] : [precos];
}
export function caminhoDelivery(slug: string) { return `/pedidos/${slug}`; }
export interface ProdutoCardapio {
  id: string;
  descricao: string;
  categoria: string;
  categoriaId: string | null;
  categoriaImagem?: string | null;
  subcategoria: string | null;
  subcategoriaId: string | null;
  detalhes: string | null;
  imagem: string | null;
  loja: number | null;
  estoque: number | null;
}
export interface CardapioPublico {
  nome: string; slug: string; pedidoSlug: string; logo: string | null; slogan: string | null; precos: PrecosCardapio;
  produtos: ProdutoCardapio[];
  /** Grupos, opções e embalagens ativos da loja (catalogo_opcoes, 0069). */
  opcoes: CatalogoOpcoes;
}
export function produtosPrincipaisCardapio(produtos: ProdutoCardapio[]) {
  return produtos.filter(produto => !produto.subcategoriaId);
}
export function adicionaisDoProdutoCardapio(produtos: ProdutoCardapio[], principal: ProdutoCardapio) {
  if (principal.subcategoriaId || !principal.categoriaId) return [];
  return produtos.filter(produto => produto.categoriaId === principal.categoriaId && !!produto.subcategoriaId);
}
export function ordenarCategoriasCardapio(categorias: string[]) {
  const semAcento = (nome: string) => nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const promocao = categorias.filter(nome => semAcento(nome) === 'promocao');
  const outras = categorias.filter(nome => semAcento(nome) !== 'promocao').sort((a, b) => a.localeCompare(b, 'pt-BR'));
  return [...promocao, ...outras];
}
