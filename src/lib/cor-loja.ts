export type EstiloLoja = 'cardapio' | 'deposito'

export const COR_LOJA_REGEX = /^#[0-9A-F]{6}$/

export const TINTA: Record<EstiloLoja, string> = { cardapio: '#1C1814', deposito: '#111418' }
export const COR_PADRAO: Record<EstiloLoja, string> = { cardapio: '#B8321F', deposito: '#FFD43B' }

export const CORES_SUGERIDAS = [
  { cor: '#B8321F', nome: 'Vermelho tomate' },
  { cor: '#2D6A3E', nome: 'Verde manjericão' },
  { cor: '#1C1814', nome: 'Preto' },
  { cor: '#C77700', nome: 'Laranja' },
  { cor: '#1D6FB8', nome: 'Azul' },
  { cor: '#FFD43B', nome: 'Amarelo' },
] as const

export function normalizarCorLoja(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const v = valor.trim().toUpperCase()
  return COR_LOJA_REGEX.test(v) ? v : null
}

/** undefined = nada a gravar (cor não mudou); null = voltar ao padrão. */
export function corParaSalvar(inicial: string | null, atual: string | null): string | null | undefined {
  const a = normalizarCorLoja(inicial)
  const b = normalizarCorLoja(atual)
  return a === b ? undefined : b
}

function luminancia(hex: string): number {
  const canal = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * canal(1) + 0.7152 * canal(3) + 0.0722 * canal(5)
}

export function contraste(a: string, b: string): number {
  const la = luminancia(a)
  const lb = luminancia(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

export function paletaDaLoja(
  cor: string | null,
  estilo: EstiloLoja,
): { cor: string; sobreCor: string; corTexto: string } {
  const c = normalizarCorLoja(cor) ?? COR_PADRAO[estilo]
  const tinta = TINTA[estilo]
  const sobreCor = contraste(c, '#FFFFFF') >= contraste(c, tinta) ? '#FFFFFF' : tinta
  const corTexto = contraste(c, '#FFFFFF') >= 4.5 ? c : tinta
  return { cor: c, sobreCor, corTexto }
}

export function cssCorDaLoja(cor: unknown, estilo: EstiloLoja): string {
  const valida = normalizarCorLoja(cor)
  if (!valida) return ''
  const p = paletaDaLoja(valida, estilo)
  return `html{--loja-cor:${p.cor};--loja-sobre-cor:${p.sobreCor};--loja-cor-texto:${p.corTexto}}`
}

/** Cliente Supabase sem tipo: types.ts não conhece cor_destaque (mesmo padrão de empresa-publica.ts). */
export type ClienteSemTipo = { from: (tabela: string) => any }

/** Cores das lojas por id. Tolerante: com erro (coluna ainda inexistente) devolve {} e nunca lança. */
export async function lerCoresDasLojas(
  cliente: ClienteSemTipo,
  ids: string[],
): Promise<Record<string, string | null>> {
  if (ids.length === 0) return {}
  try {
    const { data, error } = await cliente.from('empresa_config').select('deposito_id, cor_destaque').in('deposito_id', ids)
    if (error || !Array.isArray(data)) return {}
    const mapa: Record<string, string | null> = {}
    for (const linha of data as Array<{ deposito_id: string; cor_destaque: unknown }>) {
      mapa[linha.deposito_id] = normalizarCorLoja(linha.cor_destaque)
    }
    return mapa
  } catch {
    return {}
  }
}

/** Grava a cor da loja; exige uma linha devolvida antes de dar sucesso. */
export async function salvarCorLoja(cliente: ClienteSemTipo, depositoId: string, cor: string | null): Promise<void> {
  if (cor !== null && normalizarCorLoja(cor) !== cor) throw new Error('Cor inválida.')
  const { data, error } = await cliente
    .from('empresa_config')
    .update({ cor_destaque: cor })
    .eq('deposito_id', depositoId)
    .select('deposito_id')
  if (error || !Array.isArray(data) || data.length === 0) throw new Error('Não foi possível salvar a cor da loja.')
}
