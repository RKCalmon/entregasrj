import { describe, expect, test } from 'bun:test'
import type { ProdutoCardapio } from '../src/lib/cardapio'
import { categoriaAtiva, ehCampoEditavel, estiloDaCategoria, fatosDaLoja, filtrarCardapio, formatarDinheiro, quantidadeDigitada, resumoBarraCarrinho, semAcento } from '../src/lib/loja-visual'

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

describe('Campo em foco (teclado do iOS)', () => {
  test('busca, área de texto e conteúdo editável contam como campo', () => {
    expect(ehCampoEditavel({ tagName: 'INPUT', type: 'search' })).toBe(true)
    expect(ehCampoEditavel({ tagName: 'TEXTAREA' })).toBe(true)
    expect(ehCampoEditavel({ tagName: 'DIV', isContentEditable: true })).toBe(true)
  })
  test('caixa de marcar, botão e nada não contam', () => {
    expect(ehCampoEditavel({ tagName: 'INPUT', type: 'checkbox' })).toBe(false)
    expect(ehCampoEditavel({ tagName: 'BUTTON' })).toBe(false)
    expect(ehCampoEditavel(null)).toBe(false)
  })
})

describe('Quantidade digitada no contador', () => {
  test('fica só com os dígitos, vazio é zero e há um máximo', () => {
    expect(quantidadeDigitada('12a')).toBe(12)
    expect(quantidadeDigitada('')).toBe(0)
    expect(quantidadeDigitada('5000')).toBe(999)
    expect(quantidadeDigitada('007')).toBe(7)
  })
})

describe('Resumo da barra do carrinho', () => {
  test('sem taxa conhecida mostra o subtotal com "+ entrega"', () => {
    expect(resumoBarraCarrinho({ itens: 3, subtotal: 30, taxa: null })).toEqual({ quantidade: 3, valor: 30, complemento: '+ entrega' })
  })
  test('com taxa mostra o total já com a entrega', () => {
    expect(resumoBarraCarrinho({ itens: 3, subtotal: 30, taxa: 5 })).toEqual({ quantidade: 3, valor: 35, complemento: null })
  })
  test('taxa zero é entrega conhecida, sem complemento', () => {
    expect(resumoBarraCarrinho({ itens: 3, subtotal: 30, taxa: 0 })).toEqual({ quantidade: 3, valor: 30, complemento: null })
  })
  test('endereço fora da área diz "fora da área" em vez de "+ entrega"', () => {
    expect(resumoBarraCarrinho({ itens: 3, subtotal: 30, taxa: null, fora: true })).toEqual({ quantidade: 3, valor: 30, complemento: 'fora da área' })
  })
})
