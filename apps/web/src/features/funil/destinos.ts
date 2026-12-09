import type { Etapa } from '@/lib/tipos'
import type { FunilComEtapas } from './hooks-funis'

/** Alvos de soltar do quadro: coluna (etapa), aba de funil e zonas Ganho/Perdido. */
export type Acao = 'ganho' | 'perdido'

export const idColuna = (etapaId: string) => `etapa:${etapaId}`
export const idAba = (funilId: string) => `funil:${funilId}`
export const idZona = (acao: Acao) => `acao:${acao}`

export type Destino = { tipo: 'coluna' | 'aba' | Acao; funil: FunilComEtapas; etapa: Etapa }

/** Primeira etapa (pela ordem do funil) do tipo pedido; `null` se o funil não tem. */
export function etapaDoTipo(funil: FunilComEtapas, tipo: Acao): Etapa | null {
  return [...funil.etapas].sort((a, b) => a.posicao - b.posicao).find((e) => e.tipo === tipo) ?? null
}

/** Primeira etapa do funil (onde entram os leads novos). */
export function primeiraEtapa(funil: FunilComEtapas): Etapa | null {
  return [...funil.etapas].sort((a, b) => a.posicao - b.posicao)[0] ?? null
}

/** Zona Ganho/Perdido habilitada: o funil tem a etapa e o card ainda não está nela. */
export function zonaHabilitada(etapa: Etapa | null, card: { etapa_id: string }): boolean {
  return Boolean(etapa && etapa.id !== card.etapa_id)
}

/** A aba aceita o card se for de outro funil e esse funil tiver ao menos uma etapa. */
export function abaElegivel(funil: FunilComEtapas, card: { funil_id: string }): boolean {
  return funil.id !== card.funil_id && primeiraEtapa(funil) !== null
}

/**
 * Para onde vai o card solto em `alvo` (id do droppable). `null` quando não há o que fazer:
 * alvo desconhecido, funil sem etapa do tipo, ou o card já está na etapa.
 */
export function resolverDestino(
  alvo: string | null | undefined,
  card: { etapa_id: string; funil_id: string },
  funis: FunilComEtapas[],
  funilAtual: FunilComEtapas,
): Destino | null {
  if (!alvo) return null
  const [tipo, id] = [alvo.slice(0, alvo.indexOf(':')), alvo.slice(alvo.indexOf(':') + 1)]
  let destino: Destino | null = null
  if (tipo === 'etapa') {
    const etapa = funilAtual.etapas.find((e) => e.id === id)
    destino = etapa ? { tipo: 'coluna', funil: funilAtual, etapa } : null
  } else if (tipo === 'funil') {
    const funil = funis.find((f) => f.id === id)
    const etapa = funil && abaElegivel(funil, card) ? primeiraEtapa(funil) : null
    destino = funil && etapa ? { tipo: 'aba', funil, etapa } : null
  } else if (tipo === 'acao' && (id === 'ganho' || id === 'perdido')) {
    const etapa = etapaDoTipo(funilAtual, id)
    destino = etapa ? { tipo: id, funil: funilAtual, etapa } : null
  }
  if (!destino || destino.etapa.id === card.etapa_id) return null
  return destino
}

/** Arrasto de coluna (reordenar etapas pelo cabeçalho): id do item ordenável e o `data.current.tipo`. */
export const TIPO_COLUNA = 'coluna'
export const idOrdemColuna = (etapaId: string) => `coluna:${etapaId}`
