import { useEffect, useRef } from 'react'
import { ArrowLeft } from 'lucide-react'

/**
 * Faixa fixa de chips das categorias (tela de pedido, estilo depósito). O `voltar` vem primeiro.
 * Ao mudar a ativa, rola só a faixa (nunca a página) para o chip aparecer.
 */
export function ChipsCategorias({
  itens,
  ativa,
  onEscolher,
  voltar,
}: {
  itens: Array<{ id: string; nome: string }>
  ativa: string | null
  onEscolher: (id: string) => void
  voltar?: { rotulo: string; onClick: () => void }
}) {
  const faixa = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = faixa.current
    if (!el || !ativa) return
    const chip = el.querySelector<HTMLElement>(`[data-chip="${CSS.escape(ativa)}"]`)
    if (!chip) return
    if (chip.offsetLeft < el.scrollLeft || chip.offsetLeft + chip.offsetWidth > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = Math.max(0, chip.offsetLeft - 70)
    }
  }, [ativa])
  const chip = 'inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[15px] font-semibold '
  return (
    <nav
      aria-label="Categorias"
      className="sticky top-0 z-20 -mx-4 border-b border-[var(--loja-linha)] bg-[rgba(255,255,255,.96)] backdrop-blur-[8px]"
    >
      <div ref={faixa} className="flex gap-1 overflow-x-auto px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {voltar && (
          <button type="button" onClick={voltar.onClick} className={chip + 'text-[var(--loja-tinta)]'}>
            <ArrowLeft aria-hidden className="h-4 w-4" />
            {voltar.rotulo}
          </button>
        )}
        {itens.map(c => {
          const atual = c.id === ativa
          return (
            <button
              key={c.id}
              type="button"
              data-chip={c.id}
              aria-current={atual ? 'true' : undefined}
              onClick={() => onEscolher(c.id)}
              className={chip + (atual ? 'bg-[var(--loja-tinta)] text-white' : 'text-[var(--loja-apagado)]')}
            >
              {c.nome}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
