import { useEffect, useRef } from 'react'

export function AbasCategorias({
  categorias,
  ativa,
  onEscolher,
}: {
  categorias: Array<{ id: string; nome: string }>
  ativa: string | null
  onEscolher: (id: string) => void
}) {
  const faixa = useRef<HTMLDivElement>(null)
  // Quando a aba ativa muda, rola só a faixa (nunca a página) para ela aparecer.
  useEffect(() => {
    const el = faixa.current
    if (!el || !ativa) return
    const aba = el.querySelector<HTMLElement>(`[data-aba="${CSS.escape(ativa)}"]`)
    if (!aba) return
    const esquerda = aba.offsetLeft - 16
    if (aba.offsetLeft < el.scrollLeft || aba.offsetLeft + aba.offsetWidth > el.scrollLeft + el.clientWidth) {
      el.scrollTo({ left: Math.max(0, esquerda), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
  }, [ativa])
  return (
    <nav
      aria-label="Categorias"
      className="sticky top-0 z-20 border-b border-[var(--loja-linha)] bg-[color-mix(in_srgb,var(--loja-papel)_94%,transparent)] backdrop-blur-[8px]"
    >
      <div ref={faixa} className="flex gap-1 overflow-x-auto px-3.5 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {categorias.map(c => {
          const atual = c.id === ativa
          return (
            <button
              key={c.id}
              type="button"
              data-aba={c.id}
              aria-current={atual ? 'true' : undefined}
              onClick={() => onEscolher(c.id)}
              className={
                'min-h-10 shrink-0 whitespace-nowrap rounded-full px-3.5 text-[15px] font-semibold ' +
                (atual ? 'bg-[var(--loja-tinta)] text-[var(--loja-papel)]' : 'text-[var(--loja-apagado)]')
              }
            >
              {c.nome}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
