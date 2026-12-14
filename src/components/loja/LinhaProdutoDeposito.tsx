import { Package, Plus } from 'lucide-react'
import { Contador } from '@/components/loja/Contador'
import { formatarDinheiro } from '@/lib/loja-visual'

/**
 * Linha do produto no estilo depósito: foto (ou o quadro de 44×54 no poço) à esquerda, nome,
 * etiqueta de preço "R$ X / unidade" e, à direita, o "+" de 48px ou o contador da linha.
 * Produto com escolhas (Bloco 3, `escolher`): a etiqueta vira "a partir de R$ X" quando o preço
 * varia, e o "+" abre a folha de escolhas, com o selo de quantas unidades já estão no carrinho
 * (cada escolha é uma linha do carrinho, então não há contador aqui).
 */
export function LinhaProdutoDeposito({
  nome,
  detalhes,
  preco,
  unidade,
  imagem,
  quantidade,
  onMais,
  onMenos,
  onDigitar,
  escolher,
  desligado = false,
}: {
  nome: string
  detalhes: string | null
  preco: number
  unidade: string
  imagem: string | null
  quantidade: number
  onMais: () => void
  onMenos: () => void
  onDigitar: (qtd: number) => void
  escolher?: { aPartirDe: boolean; noCarrinho: number }
  desligado?: boolean
}) {
  return (
    <div className="-mx-4 flex items-center gap-3 border-b border-[var(--loja-linha)] px-4 py-3">
      {imagem ? (
        <img src={imagem} alt="" loading="lazy" decoding="async" className="h-[54px] w-[44px] shrink-0 rounded-[10px] bg-[var(--loja-poco)] object-cover" />
      ) : (
        <span aria-hidden className="grid h-[54px] w-[44px] shrink-0 place-items-center rounded-[10px] bg-[var(--loja-poco)] text-[#3A4350]">
          <Package className="h-5 w-5" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="m-0 break-words text-base leading-[1.25] [font-weight:650]">{nome}</p>
        {detalhes && <p className="m-0 mt-0.5 line-clamp-2 text-[13.5px] text-[var(--loja-apagado)]">{detalhes}</p>}
        <span className="num mt-[5px] inline-block rounded-[4px] bg-[var(--loja-destaque)] px-[7px] py-0.5 text-[12.5px] font-semibold text-[var(--loja-sobre-destaque)]">
          {escolher?.aPartirDe ? <>a partir de <b className="font-extrabold">{formatarDinheiro(preco)}</b></> : <><b className="font-extrabold">{formatarDinheiro(preco)}</b> / {unidade}</>}
        </span>
      </div>
      {escolher ? (
        <button
          type="button"
          aria-label={'Escolher ' + nome + (escolher.noCarrinho > 0 ? ', ' + escolher.noCarrinho + ' no carrinho' : '')}
          onClick={onMais}
          disabled={desligado}
          className="relative grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[var(--loja-poco)] text-[var(--loja-tinta)] active:scale-[.94] disabled:opacity-50"
        >
          <Plus aria-hidden className="h-5 w-5" strokeWidth={2.4} />
          {escolher.noCarrinho > 0 && (
            <span aria-hidden className="num absolute -right-1.5 -top-1.5 grid h-[22px] min-w-[22px] place-items-center rounded-full bg-[var(--loja-tinta)] px-1 text-xs font-extrabold text-white">
              {escolher.noCarrinho}
            </span>
          )}
        </button>
      ) : quantidade === 0 ? (
        <button
          type="button"
          aria-label={'Adicionar ' + nome}
          onClick={onMais}
          disabled={desligado}
          className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[var(--loja-poco)] text-[var(--loja-tinta)] active:scale-[.94] disabled:opacity-50"
        >
          <Plus aria-hidden className="h-5 w-5" strokeWidth={2.4} />
        </button>
      ) : (
        <Contador tamanho="linha" rotulo={nome} quantidade={quantidade} onMais={onMais} onMenos={onMenos} onDigitar={onDigitar} />
      )}
    </div>
  )
}
