import { describe, expect, test } from 'bun:test'
import { contraste, corParaSalvar, cssCorDaLoja, lerCoresDasLojas, normalizarCorLoja, paletaDaLoja, salvarCorLoja } from '../src/lib/cor-loja'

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

function clienteFalso(resposta: { data: any; error: any }) {
  const chamadas = { from: 0, update: null as any }
  const cadeia: any = {
    select: () => cadeia,
    in: () => Promise.resolve(resposta),
    eq: () => cadeia,
    update: (v: any) => { chamadas.update = v; return cadeia },
    then: (ok: any, ko: any) => Promise.resolve(resposta).then(ok, ko),
  }
  return { chamadas, cliente: { from: () => { chamadas.from++; return cadeia } } }
}

describe('leitura e gravação da cor', () => {
  test('lerCoresDasLojas normaliza e descarta inválidas', async () => {
    const { cliente } = clienteFalso({ data: [{ deposito_id: 'a', cor_destaque: '#b8321f' }, { deposito_id: 'b', cor_destaque: 'xx' }], error: null })
    expect(await lerCoresDasLojas(cliente, ['a', 'b'])).toEqual({ a: '#B8321F', b: null })
  })
  test('lerCoresDasLojas com erro devolve vazio', async () => {
    const { cliente } = clienteFalso({ data: null, error: { message: 'coluna inexistente' } })
    expect(await lerCoresDasLojas(cliente, ['a'])).toEqual({})
  })
  test('lerCoresDasLojas sem ids não consulta', async () => {
    const { cliente, chamadas } = clienteFalso({ data: [], error: null })
    expect(await lerCoresDasLojas(cliente, [])).toEqual({})
    expect(chamadas.from).toBe(0)
  })
  test('salvarCorLoja rejeita cor inválida sem consultar', async () => {
    const { cliente, chamadas } = clienteFalso({ data: [{ deposito_id: 'a' }], error: null })
    await expect(salvarCorLoja(cliente, 'a', 'red')).rejects.toThrow('Cor inválida.')
    expect(chamadas.from).toBe(0)
  })
  test('salvarCorLoja sem linha devolvida falha', async () => {
    const { cliente } = clienteFalso({ data: [], error: null })
    await expect(salvarCorLoja(cliente, 'a', '#2D6A3E')).rejects.toThrow('Não foi possível salvar a cor da loja.')
  })
  test('salvarCorLoja grava a cor e aceita null', async () => {
    const a = clienteFalso({ data: [{ deposito_id: 'a' }], error: null })
    await salvarCorLoja(a.cliente, 'a', '#2D6A3E')
    expect(a.chamadas.update).toEqual({ cor_destaque: '#2D6A3E' })
    const b = clienteFalso({ data: [{ deposito_id: 'a' }], error: null })
    await salvarCorLoja(b.cliente, 'a', null)
    expect(b.chamadas.update).toEqual({ cor_destaque: null })
  })
})

describe('corParaSalvar', () => {
  test('sem mudança devolve undefined', () => {
    expect(corParaSalvar('#B8321F', '#b8321f')).toBeUndefined()
    expect(corParaSalvar(null, null)).toBeUndefined()
  })
  test('voltar ao padrão devolve null', () => {
    expect(corParaSalvar('#B8321F', null)).toBeNull()
  })
  test('nova cor vem normalizada', () => {
    expect(corParaSalvar(null, '#2d6a3e')).toBe('#2D6A3E')
  })
})
