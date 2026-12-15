import { precoBase, type CatalogoOpcoes, type Embalagem } from './opcoes.shared';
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
  /** categorias.ordem (0073); nulo quando o produto não tem categoria cadastrada. */
  categoriaOrdem?: number | null;
  subcategoria: string | null;
  subcategoriaId: string | null;
  detalhes: string | null;
  imagem: string | null;
  loja: number | null;
  estoque: number | null;
}
export interface CardapioPublico {
  nome: string; slug: string; pedidoSlug: string; logo: string | null; slogan: string | null; precos: PrecosCardapio;
  corDestaque?: string | null;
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
/**
 * Nomes das seções do cardápio na ordem da loja (categorias.ordem; empate pelo nome). Sem ordem
 * (categoria só em texto, sem cadastro, ou resposta antiga) vai para o fim, menos "Promoção", que
 * nesse caso segue fixada em primeiro como antes. Com cadastro, a Promoção fica onde o dono pôs
 * (o backfill da 0073 a deixou em primeiro).
 */
export function ordenarCategoriasCardapio(categorias: ReadonlyArray<string | { nome: string; ordem?: number | null }>) {
  const semAcento = (nome: string) => nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const chave = (c: { nome: string; ordem?: number | null }) =>
    c.ordem ?? (semAcento(c.nome) === 'promocao' ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY);
  return categorias
    .map(c => (typeof c === 'string' ? { nome: c, ordem: null } : c))
    .sort((a, b) => (chave(a) !== chave(b) ? (chave(a) < chave(b) ? -1 : 1) : a.nome.localeCompare(b.nome, 'pt-BR')))
    .map(c => c.nome);
}

/** As seções (nomes de categoria) dos produtos do cardápio, na ordem da loja. */
export function categoriasDoCardapio(produtos: ReadonlyArray<Pick<ProdutoCardapio, 'categoria' | 'categoriaOrdem'>>) {
  const ordem = new Map<string, number | null>();
  for (const p of produtos) {
    const atual = ordem.get(p.categoria);
    const nova = p.categoriaOrdem ?? null;
    if (!ordem.has(p.categoria) || (nova !== null && (atual === null || atual === undefined || nova < atual))) ordem.set(p.categoria, nova);
  }
  return ordenarCategoriasCardapio([...ordem].map(([nome, o]) => ({ nome, ordem: o })));
}

/**
 * Modo de preço do pedido pelo cardápio: cardapio_precos 'estoque' → "deposito" (preco_venda e,
 * na embalagem, preco); 'loja' → "loja" (preco_loja); 'ambos' → a aba escolhida.
 */
export function modoPrecoDoCardapio(precos: PrecosCardapio, aba: 'loja' | 'estoque'): 'deposito' | 'loja' {
  const modo = precos === 'ambos' ? aba : precos;
  return modo === 'loja' ? 'loja' : 'deposito';
}

/**
 * O preço que o cardápio mostra é o que o pedido cobra: o mesmo precoBase do banco no modo do
 * cardápio (na embalagem, preco ou preco_loja; preço de loja vazio cai no normal).
 */
export function precoDoCardapio(produto: { preco_venda: number | null; preco_loja: number | null },
                                precos: PrecosCardapio, aba: 'loja' | 'estoque', embalagem?: Embalagem | null): number {
  return precoBase({ preco_venda: Number(produto.preco_venda ?? 0), preco_loja: produto.preco_loja === null ? null : Number(produto.preco_loja) },
                   modoPrecoDoCardapio(precos, aba), embalagem);
}

/**
 * O preço cobrado de um produto do cardápio público (principal ou adicional), o mesmo do card e do
 * servidor: com o produto do pedido, precoDoCardapio (preço de loja vazio cai no normal); fora do
 * catálogo do pedido, a mesma regra sobre os preços do cardápio. Sem o catálogo do pedido (ainda
 * carregando), null: a tela não mostra R$ 0,00.
 */
export function precoCobradoDoCardapio(p: Pick<ProdutoCardapio, 'id' | 'loja' | 'estoque'>,
                                       produtosDoPedido: ReadonlyArray<{ id: string; preco_venda: number | null; preco_loja: number | null }> | undefined,
                                       precos: PrecosCardapio, aba: 'loja' | 'estoque'): number | null {
  if (!produtosDoPedido) return null;
  const doPedido = produtosDoPedido.find(x => x.id === p.id);
  return precoDoCardapio(doPedido ?? { preco_venda: p.estoque, preco_loja: p.loja }, precos, aba);
}

/** O preço do produto varia com as escolhas (sabores, ou opção com acréscimo): o cartão mostra "a partir de". */
export function precoVariaComEscolhas(catalogo: CatalogoOpcoes | undefined, produtoId: string): boolean {
  if (!catalogo) return false;
  const ligados = new Set(catalogo.vinculos.filter(v => v.produto_id === produtoId).map(v => v.grupo_id));
  return catalogo.grupos.some(g => ligados.has(g.id)
    && (g.tipo === 'sabores' || g.opcoes.some(o => o.acrescimo > 0 || o.precos.some(p => p.acrescimo > 0))));
}
