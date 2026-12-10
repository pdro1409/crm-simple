import { useMemo } from 'react'
import { corDaEtapa } from './cores-etapa'
import { useFunis } from './hooks-funis'

export type EtapaVisual = { nome: string; cor: string }

/** Nome e cor de cada etapa (`etapas.cor`, como no quadro). Uma consulta para a lista inteira. */
export function useEtapasVisuais(): Map<string, EtapaVisual> {
  const { data } = useFunis()
  return useMemo(() => {
    const m = new Map<string, EtapaVisual>()
    for (const f of data ?? []) for (const e of f.etapas) m.set(e.id, { nome: e.nome, cor: corDaEtapa(e.cor, e.tipo) })
    return m
  }, [data])
}

