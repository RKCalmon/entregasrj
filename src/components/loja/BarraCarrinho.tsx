import type { EstiloLoja } from '@/lib/cor-loja'
import { formatarDinheiro } from '@/lib/loja-visual'

/**
 * Barra flutuante do carrinho: "N · Ver carrinho · total". Fica fixa a 14px do fundo mais a
 * safe-area, 12px das laterais, dentro da coluna de 680px. Escondida, desce por `transform` e fica
 * `inert` (nem foco nem clique).
 */
export function BarraCarrinho({
  estilo,
  quantidade,
  valor,
  complemento,
  visivel,
  onAbrir,
}: {
  estilo: EstiloLoja
  quantidade: number
  valor: number
  complemento?: string | null
  visivel: boolean
  onAbrir: () => void
}) {
  const cardapio = estilo === 'cardapio'
  const total = formatarDinheiro(valor)
  const rotulo = 'Ver carrinho, ' + quantidade + (quantidade === 1 ? ' item, ' : ' itens, ') + total + (complemento ? ' ' + complemento : '')
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(14px+env(safe-area-inset-bottom))] z-40 mx-auto max-w-[680px] px-3">
      <button
        type="button"
        onClick={onAbrir}
        aria-live="polite"
        aria-label={rotulo}
        inert={!visivel}
        className={
          'pointer-events-auto flex h-[58px] w-full items-center justify-between gap-3 px-[18px] text-base font-bold shadow-[var(--loja-sombra-barra)] transition-transform duration-[450ms] ease-[cubic-bezier(.16,1,.3,1)] ' +
          (cardapio
            ? 'rounded-2xl bg-[var(--loja-destaque)] text-[var(--loja-sobre-destaque)] '
            : 'rounded-[14px] bg-[var(--loja-tinta)] text-white ') +
          (visivel ? 'translate-y-0' : 'translate-y-[calc(100%+40px+env(safe-area-inset-bottom))]')
        }
      >
        <span className="flex min-w-0 items-center">
          <span
            className={
              'num mr-2.5 inline-grid h-[26px] min-w-[26px] place-items-center rounded-lg px-1 text-sm ' +
              (cardapio ? 'bg-[color-mix(in_srgb,var(--loja-sobre-destaque)_20%,transparent)]' : 'bg-white/20')
            }
          >
            {quantidade}
          </span>
          <span className="truncate">Ver carrinho</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {complemento && <span className="text-[13px] font-semibold opacity-85">{complemento}</span>}
          <span
            className={
              'num ' +
              (cardapio ? '' : 'rounded-[9px] bg-[var(--loja-destaque)] px-2.5 py-1 font-extrabold text-[var(--loja-sobre-destaque)]')
            }
          >
            {total}
          </span>
        </span>
      </button>
    </div>
  )
}
