import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const css = readFileSync(new URL('../src/styles-loja.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('styles-loja.css', () => {
  test('todo seletor fica dentro do escopo da loja', () => {
    const re = /([^{}]+)\{/g
    let m: RegExpExecArray | null
    let n = 0
    while ((m = re.exec(css))) {
      const pre = m[1].trim()
      if (pre.startsWith('@') || pre === 'from' || pre === 'to' || /^\d+%$/.test(pre)) continue
      for (const sel of pre.split(',').map((s) => s.trim())) {
        n++
        expect(sel.startsWith('.loja') || sel.startsWith('html:has(.loja')).toBe(true)
      }
    }
    expect(n).toBeGreaterThan(0)
  })
  test('sem construções proibidas', () => {
    for (const p of [':root', '@import', '@theme', '@apply']) expect(css.includes(p)).toBe(false)
  })
  test('traz os valores esperados', () => {
    for (const p of ['prefers-reduced-motion', '#2453D6', '#B8321F', '#FFD43B', '#1C1814', '#111418']) {
      expect(css.includes(p)).toBe(true)
    }
  })
})
