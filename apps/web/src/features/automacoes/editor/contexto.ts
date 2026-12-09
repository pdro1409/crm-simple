import { createContext, useContext } from 'react'
import { REFERENCIAS_VAZIAS, type Referencias } from '../resumo'

/** O que os nós e arestas do canvas precisam do editor (evita guardar dado derivado dentro dos nós). */
export type ContextoCanvas = {
  refs: Referencias
  /** Erros da última tentativa de publicar, por nó. */
  erros: ReadonlyMap<string, string[]>
  /** Saídas já ligadas: `${noId}:${saida}`. */
  ocupadas: ReadonlySet<string>
  removerAresta: (id: string) => void
}

export const CanvasCtx = createContext<ContextoCanvas>({
  refs: REFERENCIAS_VAZIAS,
  erros: new Map(),
  ocupadas: new Set(),
  removerAresta: () => {},
})

export function useCanvas() {
  return useContext(CanvasCtx)
}
