import { describe, expect, test } from 'bun:test'
import { contraste, cssCorDaLoja, normalizarCorLoja, paletaDaLoja } from '../src/lib/cor-loja'

describe('cor da loja', () => {
  test('normaliza hex válido', () => {
    expect(normalizarCorLoja(' #b8321f ')).toBe('#B8321F')
  })
  test('rejeita entradas inválidas', () => {
    for (const v of ['#abc', 'red', '#B8321F;}body{', null, 42]) {
      expect(normalizarCorLoja(v)).toBeNull()
    }
  })
  test('contraste branco/preto é 21', () => {
    expect(Math.round(contraste('#FFFFFF', '#000000'))).toBe(21)
  })
  test('paleta do cardápio e do depósito', () => {
    expect(paletaDaLoja('#B8321F', 'cardapio')).toEqual({ cor: '#B8321F', sobreCor: '#FFFFFF', corTexto: '#B8321F' })
    expect(paletaDaLoja('#FFD43B', 'deposito')).toEqual({ cor: '#FFD43B', sobreCor: '#111418', corTexto: '#111418' })
    expect(paletaDaLoja('#C77700', 'cardapio').sobreCor).toBe('#1C1814')
  })
  test('cor ausente ou inválida cai no padrão', () => {
    expect(paletaDaLoja(null, 'cardapio').cor).toBe('#B8321F')
    expect(paletaDaLoja('lixo', 'deposito').cor).toBe('#FFD43B')
  })
  test('css só sai com cor válida', () => {
    expect(cssCorDaLoja(null, 'cardapio')).toBe('')
    expect(cssCorDaLoja('#B8321F;}x', 'cardapio')).toBe('')
    expect(cssCorDaLoja('#2D6A3E', 'cardapio')).toBe(
      'html{--loja-cor:#2D6A3E;--loja-sobre-cor:#FFFFFF;--loja-cor-texto:#2D6A3E}',
    )
  })
})
