import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const sql = readFileSync(new URL('../drizzle/migrations/0065_cor_da_loja.sql', import.meta.url), 'utf8')
const journal = JSON.parse(
  readFileSync(new URL('../drizzle/migrations/meta/_journal.json', import.meta.url), 'utf8'),
) as { entries: Array<{ idx: number; tag: string; when: number }> }

describe('migração 0065 (cor da loja)', () => {
  test('cria a coluna e a restrição de hex', () => {
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS cor_destaque text')
    expect(sql).toContain("'^#[0-9A-F]{6}$'")
    expect(sql).toContain('empresa_config_cor_destaque_hex')
  })
  test('só o authenticated lê a coluna direto', () => {
    expect(sql).toContain('GRANT SELECT (cor_destaque) ON public.empresa_config TO authenticated')
  })
  test('cardapio_publico devolve corDestaque e mantém o corpo da 0047', () => {
    expect(sql).toMatch(/'corDestaque',\s*e\.cor_destaque/)
    expect(sql).toContain('p.mostrar_cardapio AND coalesce(c.mostrar_cardapio,true)')
  })
  test('função fechada e aberta só para quem chama', () => {
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.cardapio_publico(text) FROM PUBLIC, anon, authenticated;')
    expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.cardapio_publico(text) TO anon, authenticated;')
  })
  test('journal tem a 0065 depois de todas as anteriores', () => {
    const e = journal.entries.find((x) => x.tag === '0065_cor_da_loja')
    expect(e?.idx).toBe(65)
    expect(e!.when).toBe(1797192500000)
    // Migrações futuras (idx > 65) podem vir depois; só as anteriores precisam ser mais antigas.
    const anteriores = journal.entries.filter((x) => x.idx < 65).map((x) => x.when)
    expect(e!.when).toBeGreaterThan(Math.max(...anteriores))
  })
})
