import { useSyncExternalStore } from 'react'

/** `true` quando a media query casa (ex.: `(min-width: 1440px)`). */
export function useMidiaQuery(query: string): boolean {
  return useSyncExternalStore(
    (f) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {}
      const m = window.matchMedia(query)
      m.addEventListener('change', f)
      return () => m.removeEventListener('change', f)
    },
    () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false),
    () => false,
  )
}

export function casaMidia(query: string): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia) && window.matchMedia(query).matches
}
