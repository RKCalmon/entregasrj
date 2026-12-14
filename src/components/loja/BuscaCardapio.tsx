import { useRef } from 'react'
import { Search, X } from 'lucide-react'

export function BuscaCardapio({
  valor,
  onMudar,
  placeholder = 'Buscar no cardápio',
}: {
  valor: string
  onMudar: (v: string) => void
  placeholder?: string
}) {
  const campo = useRef<HTMLInputElement>(null)
  return (
    <div role="search" className="relative mx-[18px] mb-1.5 mt-4">
      <Search aria-hidden className="pointer-events-none absolute left-3.5 top-[15px] h-[18px] w-[18px] text-[var(--loja-apagado)]" />
      <input
        ref={campo}
        type="search"
        aria-label="Buscar no cardápio"
        autoComplete="off"
        enterKeyHint="search"
        placeholder={placeholder}
        value={valor}
        onChange={e => onMudar(e.target.value)}
        className="h-12 w-full appearance-none rounded-[14px] border-[1.5px] border-[var(--loja-linha)] bg-[var(--loja-papel)] pl-[42px] pr-11 text-base text-[var(--loja-tinta)] caret-[var(--loja-destaque)] outline-none placeholder:text-[var(--loja-placeholder)] focus:border-[var(--loja-tinta)] [&::-webkit-search-cancel-button]:hidden"
      />
      {valor && (
        <button
          type="button"
          aria-label="Limpar busca"
          onClick={() => {
            onMudar('')
            campo.current?.focus()
          }}
          className="absolute right-1 top-0.5 grid h-11 w-11 place-items-center rounded-xl text-[var(--loja-tinta)]"
        >
          <X aria-hidden className="h-[18px] w-[18px]" />
        </button>
      )}
    </div>
  )
}
