import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

/** Folga em px para considerar que chegou na ponta (arredondamento de zoom). */
const FOLGA = 2
/** Quanto o mouse precisa andar antes de o arrasto em área vazia começar a rolar. */
export const LIMIAR_ARRASTO_ROLAGEM = 5

export type PontasRolagem = { esquerda: boolean; direita: boolean }

/** Se ainda dá para rolar para cada lado. */
export function pontasDaRolagem(el: Pick<HTMLElement, 'scrollLeft' | 'scrollWidth' | 'clientWidth'>): PontasRolagem {
  return {
    esquerda: el.scrollLeft > FOLGA,
    direita: el.scrollLeft + el.clientWidth < el.scrollWidth - FOLGA,
  }
}

/** Acompanha a rolagem horizontal de um elemento: setas, degradês e rolar por página. */
export function useRolagemHorizontal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null)
  const [pontas, setPontas] = useState<PontasRolagem>({ esquerda: false, direita: false })

  const medir = useCallback(() => {
    const el = ref.current
    if (!el) return
    const p = pontasDaRolagem(el)
    setPontas((a) => (a.esquerda === p.esquerda && a.direita === p.direita ? a : p))
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    medir()
    el.addEventListener('scroll', medir, { passive: true })
    const obs = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(medir)
    const observarFilhos = () => {
      obs?.disconnect()
      obs?.observe(el)
      for (const filho of Array.from(el.children)) obs?.observe(filho)
      medir()
    }
    observarFilhos()
    // Colunas e abas entram e saem quando os dados chegam.
    const mut = typeof MutationObserver === 'undefined' ? null : new MutationObserver(observarFilhos)
    mut?.observe(el, { childList: true })
    return () => {
      el.removeEventListener('scroll', medir)
      obs?.disconnect()
      mut?.disconnect()
    }
  }, [medir])

  const rolar = useCallback((lado: -1 | 1) => {
    const el = ref.current
    if (!el) return
    el.scrollBy({ left: lado * Math.max(200, el.clientWidth * 0.8), behavior: 'smooth' })
  }, [])

  return { ref, pontas, rolar, medir }
}

/**
 * Arrastar com o mouse em área vazia rola o elemento na horizontal. Só começa depois de
 * `LIMIAR_ARRASTO_ROLAGEM` px, e nunca a partir de card, cabeçalho arrastável de coluna, botão, link ou campo.
 */
export function useArrastoParaRolar(ref: RefObject<HTMLElement | null>) {
  const estado = useRef<{ x: number; inicio: number; rolando: boolean; id: number } | null>(null)

  const onPointerDown = useCallback(
    (e: ReactPointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      const alvo = e.target as HTMLElement
      if (alvo.closest('[data-card-lead],[data-alca-coluna],button,a,input,select,textarea,[role="menu"],[role="dialog"]')) return
      const el = ref.current
      if (!el) return
      estado.current = { x: e.clientX, inicio: el.scrollLeft, rolando: false, id: e.pointerId }
    },
    [ref],
  )

  const onPointerMove = useCallback(
    (e: ReactPointerEvent) => {
      const s = estado.current
      const el = ref.current
      if (!s || !el || s.id !== e.pointerId) return
      const dx = e.clientX - s.x
      if (!s.rolando && Math.abs(dx) < LIMIAR_ARRASTO_ROLAGEM) return
      if (!s.rolando) {
        s.rolando = true
        el.setPointerCapture?.(e.pointerId)
        el.style.cursor = 'grabbing'
        el.style.userSelect = 'none'
      }
      el.scrollLeft = s.inicio - dx
    },
    [ref],
  )

  const terminar = useCallback(
    (e: ReactPointerEvent) => {
      const el = ref.current
      const s = estado.current
      estado.current = null
      if (!el || !s?.rolando) return
      el.releasePointerCapture?.(e.pointerId)
      el.style.cursor = ''
      el.style.userSelect = ''
    },
    [ref],
  )

  return { onPointerDown, onPointerMove, onPointerUp: terminar, onPointerCancel: terminar }
}
