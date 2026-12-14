import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const ler = (caminho: string) => readFileSync(new URL('../' + caminho, import.meta.url), 'utf8')

describe('Rotas do cliente', () => {
  test('o cardápio usa o tema da loja e mantém o link de finalizar', () => {
    const slug = ler('src/routes/$slug.tsx')
    expect(slug).toContain('TemaLoja')
    expect(slug).toContain("headLoja('cardapio')")
    expect(slug).toContain('to="/pedidos/$slug"')
    expect(slug).toContain('search={{ carrinho: true }}')
  })
  test('/pedidos/$slug continua abrindo o carrinho pela URL', () => {
    const pedidos = ler('src/routes/pedidos.$slug.tsx')
    expect(pedidos).toContain('createFileRoute("/pedidos/$slug")')
    expect(pedidos).toContain("search['carrinho'] === true || search['carrinho'] === 'true'")
    expect(pedidos).toContain('abrirCarrinhoInicial={carrinho ?? false}')
  })
  test('o tema da loja não entra no CSS global nem no __root', () => {
    for (const caminho of ['src/styles.css', 'src/routes/__root.tsx']) {
      const texto = ler(caminho)
      expect(texto.includes('styles-loja')).toBe(false)
      expect(texto.includes('.loja')).toBe(false)
    }
  })
  test('a tela de pedido usa o tema do depósito sem perder o fluxo', () => {
    const pedido = ler('src/routes/portal.pedido.tsx')
    expect(pedido).toContain('createFileRoute("/portal/pedido")')
    expect(pedido).toContain('export function FazerPedido')
    expect(pedido).toContain('TemaLoja')
    expect(pedido.includes("headLoja('deposito')") || pedido.includes('headLoja("deposito")')).toBe(true)
    expect(pedido).toContain('abrirCarrinhoInicial')
    expect(pedido).toContain('const enviarMut')
    expect(pedido).toContain('function abrirCarrinho()')
    expect(pedido).toContain('data-testid="taxa-entrega"')
    const pedidos = ler('src/routes/pedidos.$slug.tsx')
    expect(pedidos).toContain('TemaLoja')
    expect(pedidos).toContain('headLoja')
  })
})
