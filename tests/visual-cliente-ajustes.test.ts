import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const ler = (caminho: string) => readFileSync(new URL('../' + caminho, import.meta.url), 'utf8')

describe('Ajustes do visual do cliente', () => {
  test('a barra da tela de pedido sabe quando o endereço está fora da área', () => {
    const pedido = ler('src/routes/portal.pedido.tsx')
    expect(pedido).toContain('fora: !!taxaAtual?.fora')
  })
  test('o cabeçalho só sobe quando não há o link "Voltar ao início"', () => {
    const pedido = ler('src/routes/portal.pedido.tsx')
    expect(pedido.includes('<div className="-mx-4 -mt-4">')).toBe(false)
    expect(pedido).toContain('user ? "-mx-4" : "-mx-4 -mt-4"')
  })
  test('o carrinho da tela de pedido tem uma só lixeira, a do contador', () => {
    const pedido = ler('src/routes/portal.pedido.tsx')
    expect(pedido.includes('aria-label={"Remover " + it.descricao}')).toBe(false)
    const contador = ler('src/components/loja/Contador.tsx')
    expect(contador).toContain("(remove ? 'Remover ' : 'Menos ') + rotulo")
  })
  test('esvaziar o carrinho do cardápio leva o foco ao nome da loja, não à busca', () => {
    const slug = ler('src/routes/$slug.tsx')
    expect(slug.includes('input[type="search"]')).toBe(false)
    expect(slug).toContain("'.loja header h1'")
    const cabecalho = ler('src/components/loja/CabecalhoLoja.tsx')
    expect(cabecalho).toContain('tabIndex={-1}')
    // O nome recebe foco só por código: sem o contorno azul de item clicável.
    expect(ler('src/styles-loja.css')).toContain('.loja h1[tabindex="-1"]:focus-visible')
  })
  test('a ação do cabeçalho pode encolher e cortar o texto', () => {
    const cabecalho = ler('src/components/loja/CabecalhoLoja.tsx')
    expect(cabecalho).toContain('<div className="min-w-0 max-w-full">{acao}</div>')
    expect(cabecalho.includes('<div className="shrink-0">{acao}</div>')).toBe(false)
  })
  test('nome longo de tag corta só o nome e mantém "· trocar" visível', () => {
    const pedido = ler('src/routes/portal.pedido.tsx')
    expect(pedido).toContain('<span className="min-w-0 truncate">{tagAtual.nome}</span>')
    expect(pedido).toContain('<span className="shrink-0 whitespace-pre"> · trocar</span>')
  })
  test('a tela de pedido não guarda função de remover sem uso', () => {
    expect(ler('src/routes/portal.pedido.tsx').includes('function removeItem(')).toBe(false)
  })
  test('os botões do contador mini têm 44px', () => {
    const contador = ler('src/components/loja/Contador.tsx')
    expect(contador).toContain("(linha ? 'w-[42px]' : 'w-11')")
  })
  test('as telas de erro do cardápio usam o tema da loja', () => {
    const slug = ler('src/routes/$slug.tsx')
    expect(slug).toMatch(/notFoundComponent: \(\) => <TemaLoja estilo="cardapio">/)
    expect(slug).toMatch(/errorComponent: \(\{ reset \}\) => <TemaLoja estilo="cardapio">/)
  })
  test('a folha do carrinho, fora de .loja, tem o mesmo contorno de foco', () => {
    const css = ler('src/styles-loja.css')
    expect(css).toMatch(/html:has\(\.loja\) \.loja-folha :focus-visible[^{]*\{\s*outline: 2\.5px solid #2453D6;\s*outline-offset: 2px;/)
  })
  test('movimento reduzido alcança a folha e os diálogos em portal', () => {
    const css = ler('src/styles-loja.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const bloco = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(bloco).toContain('html:has(.loja) *')
    expect(bloco).toContain('html:has(.loja) *::before')
  })
})
