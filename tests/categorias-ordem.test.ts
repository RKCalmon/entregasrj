import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { compararCategorias, moverCategoria, ordenarCategorias } from '../src/lib/categorias-ordem';
import { categoriasDoCardapio, ordenarCategoriasCardapio, type ProdutoCardapio } from '../src/lib/cardapio';

const cats = [
  { id: 'a', nome: 'Pizzas', ordem: 10 },
  { id: 'b', nome: 'Massas', ordem: 20 },
  { id: 'c', nome: 'Bebidas', ordem: 30 },
];

describe('ordem das categorias', () => {
  test('ordena pela ordem e desempata pelo nome (pt-BR)', () => {
    const lista = [
      { id: '1', nome: 'Sucos', ordem: 20 }, { id: '2', nome: 'Água', ordem: 20 },
      { id: '3', nome: 'Zebra', ordem: 5 }, { id: '4', nome: 'Bolo', ordem: null },
    ];
    expect(ordenarCategorias(lista).map((c) => c.nome)).toEqual(['Zebra', 'Água', 'Sucos', 'Bolo']);
  });
  test('não altera a lista recebida', () => {
    const lista = [{ id: '1', nome: 'B', ordem: 2 }, { id: '2', nome: 'A', ordem: 1 }];
    ordenarCategorias(lista);
    expect(lista[0].nome).toBe('B');
  });
  test('compararCategorias sem ordem vai para o fim', () => {
    expect(compararCategorias({ nome: 'A' }, { nome: 'B', ordem: 99 })).toBeGreaterThan(0);
  });
});

describe('moverCategoria (troca com a vizinha)', () => {
  test('subir troca com a de cima', () => {
    expect(moverCategoria(cats, 'b', true)?.map((c) => c.nome)).toEqual(['Massas', 'Pizzas', 'Bebidas']);
  });
  test('descer troca com a de baixo', () => {
    expect(moverCategoria(cats, 'b', false)?.map((c) => c.nome)).toEqual(['Pizzas', 'Bebidas', 'Massas']);
  });
  test('renumera de 10 em 10 na nova ordem', () => {
    expect(moverCategoria(cats, 'c', true)?.map((c) => c.ordem)).toEqual([10, 20, 30]);
  });
  test('nas pontas não move', () => {
    expect(moverCategoria(cats, 'a', true)).toBeNull();
    expect(moverCategoria(cats, 'c', false)).toBeNull();
  });
  test('id que não está na lista não move', () => {
    expect(moverCategoria(cats, 'x', true)).toBeNull();
  });
  test('usa a ordem visível (ordem, nome), não a ordem do array', () => {
    const embaralhada = [cats[2], cats[0], cats[1]];
    expect(moverCategoria(embaralhada, 'c', true)?.map((c) => c.nome)).toEqual(['Pizzas', 'Bebidas', 'Massas']);
  });
});

describe('cardápio público segue a ordem das categorias', () => {
  const base: ProdutoCardapio = { id: '', descricao: '', categoria: '', categoriaId: null, subcategoria: null, subcategoriaId: null, detalhes: null, imagem: null, loja: null, estoque: null };
  const p = (categoria: string, categoriaOrdem: number | null) => ({ ...base, id: categoria, categoria, categoriaId: categoria, categoriaOrdem });

  test('as seções saem pela ordem escolhida, não pela alfabética', () => {
    expect(categoriasDoCardapio([p('Açaí', 30), p('Bebidas', 10), p('Sanduíches', 20)])).toEqual(['Bebidas', 'Sanduíches', 'Açaí']);
  });
  test('Promoção movida para baixo pelo dono fica onde ele pôs', () => {
    expect(categoriasDoCardapio([p('Promoção', 30), p('Bebidas', 10)])).toEqual(['Bebidas', 'Promoção']);
  });
  test('categoria sem cadastro (texto antigo) vai para o fim; Promoção sem cadastro segue em primeiro', () => {
    expect(categoriasDoCardapio([p('Outros', null), p('Bebidas', 10), p('Promoção', null)])).toEqual(['Promoção', 'Bebidas', 'Outros']);
  });
  test('sem ordem (resposta antiga) mantém Promoção primeiro e o resto alfabético', () => {
    expect(ordenarCategoriasCardapio(['Bebidas', 'Promoção', 'Açaí'])).toEqual(['Promoção', 'Açaí', 'Bebidas']);
  });
});

describe('telas usam a ordem das categorias', () => {
  const ler = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');
  test('o catálogo do app pede a ordem e ordena por ela', () => {
    const src = ler('../src/lib/portal-publico.functions.ts');
    expect(src).toMatch(/\.from\("categorias"\)\s*\.select\("id, nome, mostrar_app, ordem"\)/);
    expect(src).toMatch(/\.order\("ordem"\)\s*\.order\("nome"\)/);
  });
  test('a tela de pedido ordena as categorias com ordenarCategorias', () => {
    expect(ler('../src/routes/portal.pedido.tsx')).toContain('ordenarCategorias(');
  });
  test('o cardápio público monta as seções com categoriasDoCardapio', () => {
    expect(ler('../src/routes/$slug.tsx')).toContain('categoriasDoCardapio(');
  });
  test('a tela de categorias lista pela ordem e move pelo RPC', () => {
    const src = ler('../src/routes/_authenticated/categorias.tsx');
    expect(src).toContain('.order("ordem")');
    expect(src).toContain('categoria_mover');
  });
});
