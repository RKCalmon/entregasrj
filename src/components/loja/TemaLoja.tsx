import type { ReactNode } from 'react'
import lojaCss from '@/styles-loja.css?url'
import { cssCorDaLoja, type EstiloLoja } from '@/lib/cor-loja'

export function TemaLoja({ estilo, children }: { estilo: EstiloLoja; children: ReactNode }) {
  return (
    <div className="loja" data-estilo={estilo}>
      {children}
    </div>
  )
}

export function CorDaLoja({ cor, estilo }: { cor: unknown; estilo: EstiloLoja }) {
  const css = cssCorDaLoja(cor, estilo)
  if (!css) return null
  return <style>{css}</style>
}

const FONTES: Record<EstiloLoja, string> = {
  cardapio: 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..900&display=swap',
  deposito:
    'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Barlow:wght@400;500;600;700;800&display=swap',
}

export function headLoja(estilo: EstiloLoja): {
  meta: Array<Record<string, string>>
  links: Array<Record<string, string>>
} {
  return {
    meta: [
      { name: 'theme-color', content: '#FFFFFF' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
    ],
    links: [
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
      { rel: 'stylesheet', href: FONTES[estilo] },
      { rel: 'stylesheet', href: lojaCss },
    ],
  }
}
