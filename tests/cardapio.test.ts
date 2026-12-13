import { describe, expect, test } from 'bun:test';
import { normalizarNomeCardapio, modosCardapio, caminhoDelivery, produtosPrincipaisCardapio, adicionaisDoProdutoCardapio, ordenarCategoriasCardapio, type ProdutoCardapio } from '../src/lib/cardapio';
describe('Cardápio público da loja', () => {
  test('normaliza o nome escolhido no endereço', () => { expect(normalizarNomeCardapio('Mazoli')).toBe('mazoli'); });
  test('somente Venda Loja não oferece Venda Estoque', () => { expect(modosCardapio('loja')).toEqual(['loja']); });
  test('somente Venda Estoque não oferece Venda Loja', () => { expect(modosCardapio('estoque')).toEqual(['estoque']); });
  test('ambos oferece os dois cardápios', () => { expect(modosCardapio('ambos')).toEqual(['loja','estoque']); });
  test('DELIVERY do cardápio mazoli abre pedidos/mazoli', () => { expect(caminhoDelivery('mazoli')).toBe('/pedidos/mazoli'); });
});

describe('Adicionais das subcategorias no cardápio', () => {
  const principal: ProdutoCardapio = { id: 'hamburguer', descricao: 'Hambúrguer', categoria: 'Sanduíches', categoriaId: 'sanduiches', subcategoria: null, subcategoriaId: null, detalhes: null, imagem: null, loja: 20, estoque: 18 };
  const bacon: ProdutoCardapio = { ...principal, id: 'bacon', descricao: 'Bacon', subcategoria: 'Adicional', subcategoriaId: 'adicional', loja: 5, estoque: 5 };
  const queijo: ProdutoCardapio = { ...bacon, id: 'queijo', descricao: 'Queijo' };
  const pizza: ProdutoCardapio = { ...bacon, id: 'borda', categoria: 'Pizzas', categoriaId: 'pizzas' };

  test('produtos de subcategorias não aparecem na listagem principal', () => {
    expect(produtosPrincipaisCardapio([principal, bacon, queijo])).toEqual([principal]);
  });
  test('ao escolher o principal aparecem todos os adicionais da mesma categoria', () => {
    expect(adicionaisDoProdutoCardapio([principal, bacon, queijo, pizza], principal).map(item => item.id)).toEqual(['bacon', 'queijo']);
  });
  test('adicionais de outra categoria não aparecem', () => {
    expect(adicionaisDoProdutoCardapio([principal, pizza], principal)).toEqual([]);
  });
});

describe('Ordem das categorias no cardápio', () => {
  test('Promoção fica fixada em primeiro e as demais em ordem alfabética', () => {
    expect(ordenarCategoriasCardapio(['Bebidas', 'Promoção', 'Sanduíches', 'Açaí'])).toEqual(['Promoção', 'Açaí', 'Bebidas', 'Sanduíches']);
  });
  test('sem Promoção ativa a lista fica só em ordem alfabética', () => {
    expect(ordenarCategoriasCardapio(['Bebidas', 'Sanduíches', 'Açaí'])).toEqual(['Açaí', 'Bebidas', 'Sanduíches']);
  });
});
