import { useEffect, useState } from 'react'
import { ehCampoEditavel } from '@/lib/loja-visual'

/**
 * Há um campo de digitar em foco (o teclado do celular está aberto)? A barra fixa do carrinho some
 * enquanto isso, porque no iOS um `position: fixed` pula ou cobre o campo com o teclado aberto.
 * O `focusout` confere no próximo quadro, quando o foco já passou para o novo elemento.
 */
export function useCampoEmFoco(): boolean {
  const [emFoco, setEmFoco] = useState(false)
  useEffect(() => {
    if (typeof document === 'undefined') return
    let quadro = 0
    const conferir = () => setEmFoco(ehCampoEditavel(document.activeElement as HTMLInputElement | null))
    const aoEntrar = () => conferir()
    const aoSair = () => {
      if (quadro) window.cancelAnimationFrame(quadro)
      quadro = window.requestAnimationFrame(() => {
        quadro = 0
        conferir()
      })
    }
    conferir()
    document.addEventListener('focusin', aoEntrar)
    document.addEventListener('focusout', aoSair)
    return () => {
      document.removeEventListener('focusin', aoEntrar)
      document.removeEventListener('focusout', aoSair)
      if (quadro) window.cancelAnimationFrame(quadro)
    }
  }, [])
  return emFoco
}
