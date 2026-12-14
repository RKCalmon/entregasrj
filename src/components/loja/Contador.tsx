import { useState } from 'react'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { quantidadeDigitada } from '@/lib/loja-visual'

/**
 * Contador − número + da loja.
 * - `linha`: 48px, fundo tinta e texto branco (linha do produto no depósito).
 * - `mini`: 44px (botões de 44×44) com contorno interno na cor da linha, que não come altura dos botões (itens do carrinho).
 * Com `onDigitar`, o número vira um campo numérico de 16px (o iOS não dá zoom); o rascunho só vale
 * enquanto o campo está em foco, e o valor vazio (0) só é enviado ao sair do campo.
 */
export function Contador({
  quantidade,
  onMais,
  onMenos,
  onDigitar,
  rotulo,
  tamanho,
}: {
  quantidade: number
  onMais: () => void
  onMenos: () => void
  onDigitar?: (qtd: number) => void
  rotulo: string
  tamanho: 'linha' | 'mini'
}) {
  const [rascunho, setRascunho] = useState<string | null>(null)
  const linha = tamanho === 'linha'
  const caixa = linha
    ? 'h-12 rounded-xl bg-[var(--loja-tinta)] text-white'
    : 'h-11 rounded-xl shadow-[inset_0_0_0_1.5px_var(--loja-linha)] bg-[var(--loja-papel)] text-[var(--loja-tinta)]'
  const botao = (linha ? 'w-[42px]' : 'w-11') + ' grid h-full shrink-0 place-items-center rounded-xl'
  const remove = !linha && quantidade <= 1
  const MenosIcone = remove ? Trash2 : Minus
  return (
    <div className={'flex shrink-0 items-center ' + caixa}>
      <button type="button" aria-label={(remove ? 'Remover ' : 'Menos ') + rotulo} onClick={onMenos} className={botao}>
        <MenosIcone aria-hidden className="h-[18px] w-[18px]" strokeWidth={2.4} />
      </button>
      {onDigitar ? (
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          enterKeyHint="done"
          autoComplete="off"
          aria-label={'Quantidade de ' + rotulo}
          value={rascunho ?? String(quantidade)}
          onFocus={e => {
            setRascunho(String(quantidade))
            e.currentTarget.select()
          }}
          onChange={e => {
            const texto = e.target.value.replace(/\D/g, '')
            setRascunho(texto)
            const qtd = quantidadeDigitada(texto)
            if (qtd > 0) onDigitar(qtd)
          }}
          onBlur={() => {
            if (rascunho !== null && quantidadeDigitada(rascunho) === 0) onDigitar(0)
            setRascunho(null)
          }}
          className="num h-full w-10 min-w-0 bg-transparent text-center text-base font-extrabold text-inherit outline-none"
        />
      ) : (
        <span className={'num text-center ' + (linha ? 'min-w-[22px] text-base font-extrabold' : 'min-w-[18px] font-bold')}>{quantidade}</span>
      )}
      <button type="button" aria-label={'Mais ' + rotulo} onClick={onMais} className={botao}>
        <Plus aria-hidden className="h-[18px] w-[18px]" strokeWidth={2.4} />
      </button>
    </div>
  )
}
