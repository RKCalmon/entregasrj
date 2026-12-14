import type { ReactNode } from 'react'
import { CreditCard, PauseCircle, Truck } from 'lucide-react'
import type { EstiloLoja } from '@/lib/cor-loja'
import type { FatoLoja } from '@/lib/loja-visual'

function IconeFato({ tipo }: { tipo: FatoLoja['tipo'] }) {
  if (tipo === 'aberto') return <i aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-[var(--loja-ok)]" />
  if (tipo === 'pausado') return <PauseCircle aria-hidden className="h-4 w-4 shrink-0" />
  if (tipo === 'taxa') return <Truck aria-hidden className="h-4 w-4 shrink-0" />
  return <CreditCard aria-hidden className="h-4 w-4 shrink-0" />
}

export function CabecalhoLoja({
  estilo,
  nome,
  logo,
  slogan,
  fatos,
  acao,
}: {
  estilo: EstiloLoja
  nome: string
  logo: string | null
  slogan: string | null
  fatos: FatoLoja[]
  acao?: ReactNode
}) {
  const cardapio = estilo === 'cardapio'
  return (
    <header className="px-[18px] pb-3.5 pt-[22px]">
      {/* Com ação, o nome fica inteiro na linha e a ação desce para a linha de baixo quando falta espaço. */}
      <div className={acao ? 'flex flex-wrap items-center gap-x-3.5 gap-y-2.5' : 'flex items-center gap-3.5'}>
        {logo ? (
          <img
            src={logo}
            alt={'Logo de ' + nome}
            width={cardapio ? 86 : 48}
            height={cardapio ? 52 : 48}
            className={(cardapio ? 'h-[52px] w-[86px] bg-[var(--loja-tinta)]' : 'h-12 w-12 bg-[var(--loja-poco)]') + ' shrink-0 rounded-[10px] object-cover'}
          />
        ) : (
          !cardapio && (
            <span
              aria-hidden
              className="grid h-12 w-12 shrink-0 place-items-center rounded-[10px] bg-[var(--loja-destaque)] text-[26px] uppercase leading-none text-[var(--loja-sobre-destaque)] [font-family:'Barlow_Condensed','Arial_Narrow',sans-serif] [font-weight:800]"
            >
              {nome.trim().charAt(0)}
            </span>
          )
        )}
        <div className={acao ? 'min-w-0 flex-[1_1_auto]' : 'min-w-0 flex-1'}>
          <h1
            tabIndex={-1}
            className={
              'm-0 break-words uppercase leading-[.9] ' +
              (cardapio
                ? 'text-[34px] tracking-[.005em] [font-stretch:68%] [font-weight:900]'
                : "text-[30px] [font-family:'Barlow_Condensed','Arial_Narrow',sans-serif] [font-weight:800]")
            }
          >
            {nome}
          </h1>
          {slogan && <p className="mt-1 text-sm text-[var(--loja-apagado)]">{slogan}</p>}
        </div>
        {acao && <div className="min-w-0 max-w-full">{acao}</div>}
      </div>
      {fatos.length > 0 && (
        <ul className="m-0 mt-3.5 flex list-none flex-wrap gap-x-3.5 gap-y-1.5 p-0 text-sm text-[var(--loja-tinta)]">
          {fatos.map(f => (
            <li
              key={f.tipo}
              className={
                'inline-flex items-center gap-1.5 ' +
                (f.tipo === 'aberto' ? 'text-[var(--loja-ok)] [font-weight:650]' : f.tipo === 'pausado' ? 'text-[var(--loja-apagado)] font-semibold' : '')
              }
            >
              <IconeFato tipo={f.tipo} />
              {f.texto}
            </li>
          ))}
        </ul>
      )}
    </header>
  )
}
