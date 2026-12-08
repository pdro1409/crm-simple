import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Mantém a primeira ocorrência de cada `id` (paginação por posição pode repetir itens entre páginas). */
export function deduplicarPorId<T extends { id: string }>(itens: T[]): T[] {
  const vistos = new Set<string>()
  return itens.filter((i) => {
    if (vistos.has(i.id)) return false
    vistos.add(i.id)
    return true
  })
}
