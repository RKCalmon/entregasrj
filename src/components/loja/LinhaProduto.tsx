import { Plus } from 'lucide-react'
import { formatarDinheiro } from '@/lib/loja-visual'

export function LinhaProduto({
  nome,
  descricao,
  preco,
  imagem,
  onEscolher,
}: {
  nome: string
  descricao: string | null
  preco: number | null
  imagem: string | null
  onEscolher: () => void
}) {
  return (
    <button
      type="button"
      aria-label={'Adicionar ' + nome + ' ao carrinho'}
      onClick={onEscolher}
      className="relative flex w-full items-start gap-3.5 border-b border-[var(--loja-linha)] py-[15px] text-left last:border-b-0"
    >
      <span className="min-w-0 flex-1">
        <span className="block break-words text-base leading-[1.25] [font-weight:650]">{nome}</span>
        {descricao && <span className="mt-[3px] line-clamp-2 block break-words text-sm leading-[1.4] text-[var(--loja-apagado)]">{descricao}</span>}
        <span className="num mt-1.5 block text-[15px] font-bold">{formatarDinheiro(preco)}</span>
      </span>
      {imagem ? (
        <img src={imagem} alt="" loading="lazy" decoding="async" className="h-[88px] w-[88px] shrink-0 rounded-[14px] bg-[var(--loja-poco)] object-cover" />
      ) : (
        <span
          aria-hidden
          className="grid h-11 w-11 shrink-0 place-items-center self-center rounded-xl bg-[color-mix(in_srgb,var(--loja-destaque)_9%,var(--loja-papel))] text-[var(--loja-destaque-texto)]"
        >
          <Plus className="h-5 w-5" strokeWidth={2.4} />
        </span>
      )}
    </button>
  )
}
