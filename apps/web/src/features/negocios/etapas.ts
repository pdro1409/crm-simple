import { useMemo } from 'react'
import type { EtapaTipo } from '@/lib/tipos'
import type { FunilComEtapas } from '../funil/hooks-funis'

/** Etapa inicial: a pedida, senão a primeira etapa normal do funil pedido (ou do primeiro funil). */
export function etapaInicial(funis: FunilComEtapas[], etapaId?: string | null, funilId?: string | null): string | null {
  if (etapaId && funis.some((f) => f.etapas.some((e) => e.id === etapaId))) return etapaId
  const funil = funis.find((f) => f.id === funilId) ?? funis[0]
  return (funil?.etapas.find((e) => e.tipo === 'normal') ?? funil?.etapas[0])?.id ?? null
}

/** Etapa com o funil, a posição e a cor gravada. */
export type EtapaLocalizada = {
  id: string
  nome: string
  tipo: EtapaTipo
  cor: string | null
  indice: number
  funil: FunilComEtapas
}

export function useLocalizarEtapa(funis: FunilComEtapas[]) {
  return useMemo(() => {
    const m = new Map<string, EtapaLocalizada>()
    for (const f of funis) f.etapas.forEach((e, i) => m.set(e.id, { id: e.id, nome: e.nome, tipo: e.tipo, cor: e.cor, indice: i, funil: f }))
    return m
  }, [funis])
}

