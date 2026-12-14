import { Plus } from 'lucide-react'
import { formatarDinheiro } from '@/lib/loja-visual'

export function ListaBebidas({
  itens,
  onEscolher,
  desligado = false,
}: {
  itens: Array<{ id: string; nome: string; preco: number | null; aPartirDe?: boolean }>
  onEscolher: (id: string) => void
  /** Bloco 3: desligado enquanto o catálogo de opções não carregou. */
  desligado?: boolean
}) {
  return (
    <ul className="m-0 list-none p-0">
      {itens.map(item => (
        <li key={item.id} className="flex min-h-[52px] items-center gap-2">
          <span className="min-w-0 max-w-[62%] truncate text-base [font-weight:550]">{item.nome}</span>
          <span aria-hidden className="min-w-4 flex-1 translate-y-1 border-b-2 border-dotted border-[#C9C1B4]" />
          {/* Sem preço (o catálogo ainda carrega): nada, em vez de R$ 0,00. */}
          {item.preco !== null && <span className="num whitespace-nowrap text-[15px] font-bold">{item.aPartirDe && <span className="text-[12.5px] font-semibold text-[var(--loja-apagado)]">a partir de </span>}{formatarDinheiro(item.preco)}</span>}
          <button
            type="button"
            aria-label={'Adicionar ' + item.nome}
            onClick={() => onEscolher(item.id)}
            disabled={desligado}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[color-mix(in_srgb,var(--loja-destaque)_9%,var(--loja-papel))] text-[var(--loja-destaque-texto)] active:scale-[.94] disabled:opacity-50"
          >
            <Plus aria-hidden className="h-5 w-5" strokeWidth={2.4} />
          </button>
        </li>
      ))}
    </ul>
  )
}
