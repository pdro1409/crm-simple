import { useMemo } from 'react'
import { corDaEtapa } from './cores-etapa'
import { useFunis } from './hooks-funis'

export type EtapaVisual = { nome: string; cor: string }

/** Nome e cor de cada etapa (cor pela posição no funil, como no quadro). Uma consulta para a lista inteira. */
export function useEtapasVisuais(): Map<string, EtapaVisual> {
  const { data } = useFunis()
  return useMemo(() => {
    const m = new Map<string, EtapaVisual>()
    for (const f of data ?? []) f.etapas.forEach((e, i) => m.set(e.id, { nome: e.nome, cor: corDaEtapa(e.tipo, i) }))
    return m
  }, [data])
}

