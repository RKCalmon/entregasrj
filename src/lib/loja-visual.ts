import type { ProdutoCardapio } from './cardapio'

/** Regras puras do visual da loja (cardápio e tela de pedido). Sem React, testadas em tests/loja-visual.test.ts. */

export function formatarDinheiro(valor: number | null): string {
  return Number(valor ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

export function filtrarCardapio(produtos: ProdutoCardapio[], busca: string): ProdutoCardapio[] {
  const termo = semAcento(busca)
  if (!termo) return produtos
  return produtos.filter(p => semAcento(p.descricao + ' ' + (p.detalhes ?? '') + ' ' + p.categoria).includes(termo))
}

/** Categoria só de nomes e preços (sem foto nem descrição) vira a lista pontilhada das bebidas. */
export function estiloDaCategoria(produtos: ProdutoCardapio[]): 'lista' | 'linhas' {
  return produtos.length > 0 && produtos.every(p => !p.imagem && !p.detalhes) ? 'lista' : 'linhas'
}

/** Scroll-spy: a última seção cujo topo já passou da linha; se nenhuma, a primeira. */
export function categoriaAtiva(secoes: Array<{ id: string; topo: number }>, linha: number): string | null {
  if (!secoes.length) return null
  let ativa = secoes[0].id
  for (const s of secoes) if (s.topo <= linha) ativa = s.id
  return ativa
}

export type FatoLoja = { tipo: 'aberto' | 'pausado' | 'taxa' | 'pagamento'; texto: string }

export function fatosDaLoja(e: {
  disponivel: boolean | undefined
  taxaPadrao: number
  faixas: Array<{ km: number; taxa: number }>
}): FatoLoja[] {
  const fatos: FatoLoja[] = []
  if (e.disponivel === true) fatos.push({ tipo: 'aberto', texto: 'Recebendo pedidos' })
  else if (e.disponivel === false) fatos.push({ tipo: 'pausado', texto: 'Entregas pausadas agora' })
  const faixas = e.faixas.filter(f => f.km > 0)
  if (faixas.length) {
    const menor = Math.min(...faixas.map(f => f.taxa))
    fatos.push({ tipo: 'taxa', texto: menor === 0 ? 'Entrega grátis por perto' : 'Entrega a partir de ' + formatarDinheiro(menor) })
  } else if (e.taxaPadrao > 0) {
    fatos.push({ tipo: 'taxa', texto: 'Entrega ' + formatarDinheiro(e.taxaPadrao) })
  }
  // As mesmas formas de `formasPagamento` em portal.pedido.tsx.
  fatos.push({ tipo: 'pagamento', texto: 'Pix, cartão e dinheiro' })
  return fatos
}

const INPUT_SEM_TECLADO = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color'])

/** Campo que abre o teclado do celular: enquanto ele está em foco, a barra fixa do carrinho some. */
export function ehCampoEditavel(el: { tagName?: string; isContentEditable?: boolean; type?: string } | null): boolean {
  if (!el) return false
  if (el.isContentEditable) return true
  const tag = (el.tagName ?? '').toUpperCase()
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') return !INPUT_SEM_TECLADO.has((el.type ?? 'text').toLowerCase())
  return false
}

/** Número digitado no contador: só os dígitos, vazio é zero, nunca acima do máximo. */
export function quantidadeDigitada(texto: string, maximo = 999): number {
  const digitos = texto.replace(/\D/g, '')
  if (!digitos) return 0
  return Math.min(Number(digitos), maximo)
}

/** Barra do carrinho na tela de pedido: sem taxa conhecida, o subtotal com "+ entrega"; senão, o total. */
export function resumoBarraCarrinho(e: { itens: number; subtotal: number; taxa: number | null; fora?: boolean }): {
  quantidade: number
  valor: number
  complemento: string | null
} {
  if (e.taxa === null) return { quantidade: e.itens, valor: e.subtotal, complemento: e.fora ? 'fora da área' : '+ entrega' }
  return { quantidade: e.itens, valor: e.subtotal + e.taxa, complemento: null }
}
