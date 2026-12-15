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
        <li key={item.id} className="flex min-h-[52px] items-center gap-2 py-1.5">
          {/* Nome, pontilhado e valor alinhados pela base; o botão fica no centro da linha. */}
          <span className="flex min-w-0 flex-1 items-end gap-2">
            {/* No celular o nome quebra em até duas linhas em vez de virar "Pizza 30 cm (1 sab…". */}
            <span className="line-clamp-2 min-w-0 shrink break-words text-base leading-[1.25] [font-weight:550]">{item.nome}</span>
            <span aria-hidden className="mb-[5px] min-w-4 flex-1 border-b-2 border-dotted border-[#C9C1B4]" />
            {/* Sem preço (o catálogo ainda carrega): nada, em vez de R$ 0,00. */}
            {/* "a partir de" fica sobre o valor: na mesma linha, ele tomava a largura do nome. */}
            {item.preco !== null && <span className="num flex shrink-0 flex-col items-end whitespace-nowrap text-[15px] font-bold leading-tight">{item.aPartirDe && <span className="text-[11.5px] font-semibold text-[var(--loja-apagado)]">a partir de</span>}{formatarDinheiro(item.preco)}</span>}
          </span>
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
