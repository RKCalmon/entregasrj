import { describe, expect, test } from 'bun:test'
import type { ProdutoCardapio } from '../src/lib/cardapio'
import { categoriaAtiva, estiloDaCategoria, fatosDaLoja, filtrarCardapio, formatarDinheiro, semAcento } from '../src/lib/loja-visual'

const base: ProdutoCardapio = { id: 'x', descricao: 'X', categoria: 'Geral', categoriaId: 'geral', subcategoria: null, subcategoriaId: null, detalhes: null, imagem: null, loja: 10, estoque: 9 }
const agua: ProdutoCardapio = { ...base, id: 'agua', descricao: 'Água mineral', categoria: 'Bebidas' }
const pizza: ProdutoCardapio = { ...base, id: 'pizza', descricao: 'Margherita', categoria: 'Pizzas' }
const lanche: ProdutoCardapio = { ...base, id: 'lanche', descricao: 'Pão da casa', categoria: 'Lanches', detalhes: 'Com calabresa e queijo' }

describe('Busca do cardápio', () => {
  test('tira acento, espaços nas pontas e maiúsculas', () => {
    expect(semAcento(' Água Tônica ')).toBe('agua tonica')
  })
  test('acha sem acento, pela categoria e pelos detalhes', () => {
    const todos = [agua, pizza, lanche]
    expect(filtrarCardapio(todos, 'agua').map(p => p.id)).toEqual(['agua'])
    expect(filtrarCardapio(todos, 'PIZZA').map(p => p.id)).toEqual(['pizza'])
    expect(filtrarCardapio(todos, 'calabresa').map(p => p.id)).toEqual(['lanche'])
  })
  test('busca vazia devolve todos', () => {
    expect(filtrarCardapio([agua, pizza, lanche], '')).toEqual([agua, pizza, lanche])
  })
})

describe('Estilo da categoria', () => {
  test('só nomes e preços vira lista', () => {
    expect(estiloDaCategoria([agua, { ...agua, id: 'b' }])).toBe('lista')
  })
  test('com imagem fica em linhas', () => {
    expect(estiloDaCategoria([agua, { ...agua, id: 'b', imagem: 'https://x/y.jpg' }])).toBe('linhas')
  })
  test('lista vazia fica em linhas', () => {
    expect(estiloDaCategoria([])).toBe('linhas')
  })
})

describe('Categoria ativa (scroll-spy)', () => {
  test('a última seção que passou da linha', () => {
    expect(categoriaAtiva([{ id: 'a', topo: -300 }, { id: 'b', topo: 40 }, { id: 'c', topo: 500 }], 72)).toBe('b')
  })
  test('com todas abaixo da linha fica a primeira', () => {
    expect(categoriaAtiva([{ id: 'a', topo: 300 }, { id: 'b', topo: 600 }], 72)).toBe('a')
  })
  test('sem seções devolve null', () => {
    expect(categoriaAtiva([], 72)).toBeNull()
  })
})

describe('Fatos da loja', () => {
  const textos = (f: ReturnType<typeof fatosDaLoja>) => f.map(x => x.texto)
  test('aberta com faixas mostra a menor taxa', () => {
    expect(textos(fatosDaLoja({ disponivel: true, taxaPadrao: 7, faixas: [{ km: 2, taxa: 5 }, { km: 5, taxa: 8 }] }))).toEqual([
      'Recebendo pedidos',
      'Entrega a partir de ' + formatarDinheiro(5),
      'Pix, cartão e dinheiro',
    ])
  })
  test('sem faixas usa a taxa padrão', () => {
    expect(textos(fatosDaLoja({ disponivel: true, taxaPadrao: 7, faixas: [] }))).toContain('Entrega ' + formatarDinheiro(7))
  })
  test('sem taxa conhecida não mostra fato de taxa', () => {
    expect(fatosDaLoja({ disponivel: true, taxaPadrao: 0, faixas: [] }).some(f => f.tipo === 'taxa')).toBe(false)
  })
  test('faixa com taxa zero é entrega grátis por perto', () => {
    expect(textos(fatosDaLoja({ disponivel: true, taxaPadrao: 7, faixas: [{ km: 2, taxa: 0 }, { km: 5, taxa: 8 }] }))).toContain('Entrega grátis por perto')
  })
  test('pausada e desconhecida', () => {
    expect(textos(fatosDaLoja({ disponivel: false, taxaPadrao: 0, faixas: [] }))).toContain('Entregas pausadas agora')
    const desconhecida = fatosDaLoja({ disponivel: undefined, taxaPadrao: 0, faixas: [] })
    expect(desconhecida.some(f => f.tipo === 'aberto' || f.tipo === 'pausado')).toBe(false)
    expect(textos(desconhecida)).toEqual(['Pix, cartão e dinheiro'])
  })
  test('dinheiro nulo vira zero', () => {
    expect(formatarDinheiro(null)).toBe((0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))
  })
})
