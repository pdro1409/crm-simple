import { useCallback, useState, useSyncExternalStore } from 'react'

/** Coluna do lead ao lado do chat: 360 px, ou 320 px quando o espaço está apertado. */
export const LARGURA_COLUNA = 360
export const LARGURA_COLUNA_MEDIA = 320
/** O chat nunca fica mais estreito que isso com a coluna ao lado. */
export const LARGURA_MIN_CHAT = 520
/** Gaveta por cima do chat quando a coluna não cabe. */
export const LARGURA_GAVETA = 380

export type ModoLead = { modo: 'coluna'; largura: number } | { modo: 'gaveta' } | { modo: 'tela-cheia' }

/**
 * Onde o painel do lead fica, pela largura da área chat + lead (não da janela):
 * coluna de 360 px se o chat mantém 520 px; senão de 320 px; senão gaveta. No celular, tela cheia.
 */
export function decidirModoLead(larguraArea: number, celular: boolean): ModoLead {
  if (celular) return { modo: 'tela-cheia' }
  if (larguraArea >= LARGURA_COLUNA + LARGURA_MIN_CHAT) return { modo: 'coluna', largura: LARGURA_COLUNA }
  if (larguraArea >= LARGURA_COLUNA_MEDIA + LARGURA_MIN_CHAT) return { modo: 'coluna', largura: LARGURA_COLUNA_MEDIA }
  return { modo: 'gaveta' }
}

/** Largura do elemento, atualizada pelo `ResizeObserver` (0 enquanto não há elemento). */
export function useLarguraElemento(el: HTMLElement | null): number {
  const assinar = useCallback(
    (avisar: () => void) => {
      if (!el || typeof ResizeObserver === 'undefined') return () => {}
      const ro = new ResizeObserver(avisar)
      ro.observe(el)
      return () => ro.disconnect()
    },
    [el],
  )
  return useSyncExternalStore(
    assinar,
    () => el?.clientWidth ?? 0,
    () => 0,
  )
}

export const CHAVE_PAINEL_RECOLHIDO = 'atendy:painel-lead-recolhido'

export function lerRecolhido(): boolean {
  try {
    return localStorage.getItem(CHAVE_PAINEL_RECOLHIDO) === '1'
  } catch {
    return false
  }
}

/** Preferência "Recolher painel" da coluna, salva no navegador. Começa expandido. */
export function usePainelRecolhido(): [boolean, (v: boolean) => void] {
  const [recolhido, setRecolhido] = useState(lerRecolhido)
  const mudar = useCallback((v: boolean) => {
    setRecolhido(v)
    try {
      localStorage.setItem(CHAVE_PAINEL_RECOLHIDO, v ? '1' : '0')
    } catch {
      // sem localStorage: a preferência vale só nesta sessão
    }
  }, [])
  return [recolhido, mudar]
}
