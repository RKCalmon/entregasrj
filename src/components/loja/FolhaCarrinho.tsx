import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Contador } from '@/components/loja/Contador'
import { rotuloDoItemCarrinho, valorItemCarrinho, type ItemCarrinhoPedido } from '@/lib/carrinho-pedido'
import { formatarDinheiro } from '@/lib/loja-visual'

/**
 * Carrinho em folha de baixo (cardápio). Só apresentação: os itens, o subtotal e as ações vêm por
 * props, e o rodapé traz os botões da rota. A folha não tem campo de digitar (teclado do iOS).
 * O fechar padrão do Sheet (16px) fica escondido; no lugar, um fechar de 44px.
 * O "Desfazer" fica dentro da folha (`removido`/`onDesfazer`): a folha é modal, então um aviso do
 * sonner fora dela não recebe toque nem foco. `onCloseAutoFocus` diz para onde o foco volta.
 */
export function FolhaCarrinho({
  aberta,
  onFechar,
  titulo,
  descricao,
  itens,
  subtotal,
  onQuantidade,
  onRemoverAdicional,
  rodape,
  removido,
  onDesfazer,
  onCloseAutoFocus,
}: {
  aberta: boolean
  onFechar: () => void
  titulo: string
  descricao: string
  itens: ItemCarrinhoPedido[]
  subtotal: number
  onQuantidade: (id: string, qtd: number) => void
  onRemoverAdicional: (produtoId: string, adicionalId: string) => void
  rodape: ReactNode
  removido?: string | null
  onDesfazer?: () => void
  onCloseAutoFocus?: (evento: Event) => void
}) {
  const desfazer = useRef<HTMLButtonElement>(null)
  const conteudo = useRef<HTMLDivElement>(null)
  // O botão "Menos" some junto com o item: o foco passa para o "Desfazer" que aparece no lugar.
  useEffect(() => {
    if (removido) desfazer.current?.focus({ preventScroll: true })
  }, [removido])
  return (
    <Sheet open={aberta} onOpenChange={aberto => { if (!aberto) onFechar() }}>
      <SheetContent
        ref={conteudo}
        side="bottom"
        onCloseAutoFocus={onCloseAutoFocus}
        className="loja-folha mx-auto flex max-h-[94dvh] max-w-[680px] flex-col gap-0 rounded-t-[22px] border-0 bg-[var(--loja-papel)] p-0 pb-[env(safe-area-inset-bottom)] text-[var(--loja-tinta)] [animation-timing-function:cubic-bezier(.16,1,.3,1)] [&>button:first-child]:hidden"
      >
        <div aria-hidden className="mx-auto mt-2 h-[5px] w-10 shrink-0 rounded-[5px] bg-[#D2C6B2]" />
        <SheetClose aria-label="Fechar" className="absolute right-2.5 top-2.5 z-[2] grid h-11 w-11 place-items-center rounded-full bg-[rgba(255,253,248,.92)] text-[var(--loja-tinta)]">
          <X aria-hidden className="h-5 w-5" />
        </SheetClose>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[18px] pb-[18px] pt-1.5">
          <SheetTitle className="mb-0.5 mt-[18px] pr-12 text-[28px] uppercase leading-none text-[var(--loja-tinta)] [font-stretch:70%] [font-weight:900]">{titulo}</SheetTitle>
          <SheetDescription className="mt-1 text-[15px] leading-[1.45] text-[var(--loja-apagado)]">{descricao}</SheetDescription>
          {itens.map(item => (
            <div key={item.id} className="flex gap-3 border-b border-[var(--loja-linha)] py-3.5">
              <div className="min-w-0 flex-1">
                <p className="m-0 break-words [font-weight:650]">{item.descricao}</p>
                {!!item.linhas?.length && (
                  <ul className="m-0 mt-0.5 list-none p-0 text-[13.5px] leading-[1.4] text-[var(--loja-apagado)]">
                    {item.linhas.map((linha, i) => <li key={i} className="break-words">{linha}</li>)}
                  </ul>
                )}
                <p className="num m-0 mt-0.5 text-[13.5px] leading-[1.4] text-[var(--loja-apagado)]">{item.qtd} {item.unidade} × {formatarDinheiro(item.preco)}</p>
                {item.adicionais?.map(adicional => (
                  <div key={adicional.id} className="mt-1.5 flex items-center gap-2 border-l-2 border-[var(--loja-linha)] pl-2.5">
                    <div className="min-w-0 flex-1 text-[13.5px] leading-[1.4]">
                      <p className="m-0 break-words">+ {adicional.qtd} × {adicional.descricao} <span className="num text-[var(--loja-apagado)]">· {formatarDinheiro(adicional.preco * adicional.qtd)}</span></p>
                      {adicional.subcategoria && <p className="m-0 text-xs text-[var(--loja-apagado)]">{adicional.subcategoria}</p>}
                    </div>
                    <button
                      type="button"
                      aria-label={'Tirar ' + adicional.descricao + ' de ' + rotuloDoItemCarrinho(item)}
                      onClick={() => onRemoverAdicional(item.id, adicional.id)}
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[var(--loja-apagado)]"
                    >
                      <X aria-hidden className="h-[18px] w-[18px]" />
                    </button>
                  </div>
                ))}
                <p className="num m-0 mt-1.5 font-bold">{formatarDinheiro(valorItemCarrinho(item))}</p>
              </div>
              <div className="self-center">
                <Contador
                  tamanho="mini"
                  rotulo={rotuloDoItemCarrinho(item)}
                  quantidade={item.qtd}
                  onMenos={() => onQuantidade(item.id, item.qtd - 1)}
                  onMais={() => onQuantidade(item.id, item.qtd + 1)}
                />
              </div>
            </div>
          ))}
          {itens.length ? (
            <div className="num mt-3.5 flex justify-between gap-3 text-base font-bold">
              <span>Subtotal</span>
              <span>{formatarDinheiro(subtotal)}</span>
            </div>
          ) : (
            <p className="py-8 text-center text-[15px] text-[var(--loja-apagado)]">Seu carrinho está vazio.</p>
          )}
        </div>
        <div aria-live="polite" className="shrink-0">
          {removido && onDesfazer && (
            <div className="flex items-center gap-3 border-t border-[var(--loja-linha)] bg-[var(--loja-poco)] py-1 pl-[18px] pr-2">
              <p className="m-0 min-w-0 flex-1 break-words text-[15px]"><b className="[font-weight:650]">{removido}</b> saiu do carrinho</p>
              <button
                ref={desfazer}
                type="button"
                onClick={() => {
                  onDesfazer()
                  conteudo.current?.focus({ preventScroll: true })
                }}
                className="min-h-11 shrink-0 rounded-xl px-3 text-[15px] font-bold text-[var(--loja-destaque-texto)] underline underline-offset-2"
              >
                Desfazer
              </button>
            </div>
          )}
        </div>
        <div className="shrink-0 border-t border-[var(--loja-linha)] bg-[var(--loja-papel)] px-[18px] pb-3.5 pt-3">{rodape}</div>
      </SheetContent>
    </Sheet>
  )
}
