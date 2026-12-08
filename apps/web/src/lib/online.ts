import { useEffect, useState, useSyncExternalStore } from 'react'

type EstadoRede = { online: boolean; desde: Date | null }

let estado: EstadoRede = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  desde: typeof navigator !== 'undefined' && !navigator.onLine ? new Date() : null,
}
const ouvintes = new Set<() => void>()

function atualizar(online: boolean) {
  if (online === estado.online) return
  estado = { online, desde: online ? null : new Date() }
  ouvintes.forEach((f) => f())
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => atualizar(true))
  window.addEventListener('offline', () => atualizar(false))
}

function assinar(f: () => void) {
  ouvintes.add(f)
  return () => ouvintes.delete(f)
}

/** Estado da rede do navegador. `desde` = quando caiu. */
export function useRede(): EstadoRede {
  return useSyncExternalStore(
    assinar,
    () => estado,
    () => estado,
  )
}

/** Só para testes. */
export function definirRedeParaTeste(online: boolean, desde?: Date) {
  estado = { online, desde: online ? null : (desde ?? new Date()) }
  ouvintes.forEach((f) => f())
}

/** `true` depois de `ms` sem rede (evita a faixa piscar em quedas curtas). */
export function useOfflineHaMais(ms = 5000): { offline: boolean; desde: Date | null } {
  const { online, desde } = useRede()
  const [liberadaPara, setLiberadaPara] = useState<Date | null>(null)
  useEffect(() => {
    if (online || !desde) return
    const t = setTimeout(() => setLiberadaPara(desde), Math.max(0, ms - (Date.now() - desde.getTime())))
    return () => clearTimeout(t)
  }, [online, desde, ms])
  return { offline: !online && desde !== null && liberadaPara === desde, desde }
}
