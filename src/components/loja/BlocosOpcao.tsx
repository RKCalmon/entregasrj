/** Blocos de 2 colunas no poço (tags, categorias e subcategorias da tela de pedido). */
export function BlocosOpcao({
  itens,
  onEscolher,
}: {
  itens: Array<{ id: string; nome: string; detalhe?: string }>
  onEscolher: (id: string) => void
}) {
  return (
    <div className="grid grid-cols-2 gap-[10px]">
      {itens.map(item => (
        <button
          key={item.id}
          type="button"
          onClick={() => onEscolher(item.id)}
          className="flex min-h-20 min-w-0 flex-col justify-end rounded-[14px] bg-[var(--loja-poco)] px-3 pb-[11px] pt-[9px] text-left text-[var(--loja-tinta)] active:scale-[.98]"
        >
          <span className="break-words text-[15px] font-bold leading-[1.2]">{item.nome}</span>
          {item.detalhe && <span className="mt-px text-[12.5px] text-[var(--loja-apagado)]">{item.detalhe}</span>}
        </button>
      ))}
    </div>
  )
}
