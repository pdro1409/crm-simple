import { useEffect, useRef, type MouseEvent, type TouchEvent } from 'react'

/** Quanto o dedo fica parado na bolha para abrir o menu de toque (ms). */
export const ESPERA_TOQUE_LONGO = 450
/** Quanto o dedo pode andar sem cancelar o toque longo (px): mais que isso é rolagem ou deslize. */
const TOLERANCIA_MOVIMENTO = 10

export type HandlersToque = {
  onTouchStart?: (e: TouchEvent) => void
  onTouchMove?: (e: TouchEvent) => void
  onTouchEnd?: (e: TouchEvent) => void
  onTouchCancel?: (e: TouchEvent) => void
  onContextMenu?: (e: MouseEvent) => void
}

/**
 * Toque longo (~450 ms com o dedo parado) chama `aoPressionar`. Mexer o dedo, tirar antes do tempo ou
 * um segundo dedo cancelam. Depois de disparar, o "click" sintético do fim do toque é cancelado (para
 * não abrir um link da bolha) e o menu de contexto do navegador não aparece.
 */
export function usePressionarLongo(aoPressionar: (() => void) | undefined, espera = ESPERA_TOQUE_LONGO): HandlersToque {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inicio = useRef<{ x: number; y: number } | null>(null)
  const disparou = useRef(false)

  function parar() {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }

  useEffect(() => parar, [])

  if (!aoPressionar) return {}

  return {
    onTouchStart: (e) => {
      parar()
      disparou.current = false
      const t = e.touches[0]
      if (!t || e.touches.length > 1) {
        inicio.current = null
        return
      }
      inicio.current = { x: t.clientX, y: t.clientY }
      timer.current = setTimeout(() => {
        timer.current = null
        disparou.current = true
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate?.(10)
        aoPressionar()
      }, espera)
    },
    onTouchMove: (e) => {
      const t = e.touches[0]
      const i = inicio.current
      if (!t || !i) return
      if (Math.abs(t.clientX - i.x) > TOLERANCIA_MOVIMENTO || Math.abs(t.clientY - i.y) > TOLERANCIA_MOVIMENTO) {
        parar()
        inicio.current = null
      }
    },
    onTouchEnd: (e) => {
      parar()
      inicio.current = null
      if (disparou.current) {
        disparou.current = false
        if (e.cancelable) e.preventDefault()
      }
    },
    onTouchCancel: () => {
      parar()
      inicio.current = null
    },
    onContextMenu: (e) => {
      if (inicio.current || disparou.current) e.preventDefault()
    },
  }
}

/** Junta dois conjuntos de handlers de toque (ex.: deslizar para responder + toque longo). */
export function juntarHandlers(a: HandlersToque, b: HandlersToque): HandlersToque {
  const chaves = ['onTouchStart', 'onTouchMove', 'onTouchEnd', 'onTouchCancel', 'onContextMenu'] as const
  const r: HandlersToque = {}
  for (const k of chaves) {
    const fa = a[k] as ((e: never) => void) | undefined
    const fb = b[k] as ((e: never) => void) | undefined
    if (fa && fb) {
      ;(r as Record<string, (e: never) => void>)[k] = (e: never) => {
        fa(e)
        fb(e)
      }
    } else if (fa || fb) {
      ;(r as Record<string, (e: never) => void>)[k] = (fa ?? fb)!
    }
  }
  return r
}
