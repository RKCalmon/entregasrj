import { useEffect, useState } from 'react'
import { categoriaAtiva } from '@/lib/loja-visual'

/** Seção visível sob a faixa fixa: escuta o scroll da janela (passivo, um cálculo por quadro). */
export function useScrollSpy(ids: string[], deslocamento: number): string | null {
  const [ativa, setAtiva] = useState<string | null>(ids[0] ?? null)
  const chave = ids.join('|')
  useEffect(() => {
    if (typeof window === 'undefined') return
    let quadro = 0
    const medir = () => {
      quadro = 0
      const secoes: Array<{ id: string; topo: number }> = []
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el) secoes.push({ id, topo: el.getBoundingClientRect().top })
      }
      setAtiva(categoriaAtiva(secoes, deslocamento))
    }
    const aoRolar = () => {
      if (!quadro) quadro = window.requestAnimationFrame(medir)
    }
    medir()
    window.addEventListener('scroll', aoRolar, { passive: true })
    window.addEventListener('resize', aoRolar, { passive: true })
    return () => {
      window.removeEventListener('scroll', aoRolar)
      window.removeEventListener('resize', aoRolar)
      if (quadro) window.cancelAnimationFrame(quadro)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, deslocamento])
  return ativa
}
