import type { Conversa } from '@/lib/tipos'

/** Até quanto tempo de espera a pílula fica azul; depois, vermelha com relógio. */
export const LIMITE_ESPERA_MS = 2 * 60 * 60_000

export type PilulaEspera = { texto: string; atrasada: boolean }

/**
 * Pílula de espera do item da lista: tempo desde a mensagem mais antiga do lead ainda sem resposta
 * (`aguardando_desde`), em minutos até 1 h ("12m") e em horas depois ("3h", "119h"). Só com a conversa aberta ou em
 * espera. Azul até 2 h; vermelha depois.
 */
export function pilulaEspera(
  c: Partial<Pick<Conversa, 'aguardando_desde' | 'situacao'>>,
  agora: Date,
): PilulaEspera | null {
  if (!c.aguardando_desde) return null
  if (c.situacao && c.situacao !== 'aberta' && c.situacao !== 'em_espera') return null
  const desde = new Date(c.aguardando_desde).getTime()
  if (Number.isNaN(desde)) return null
  const ms = Math.max(0, agora.getTime() - desde)
  const minutos = Math.floor(ms / 60_000)
  const texto = minutos < 60 ? `${Math.max(1, minutos)}m` : `${Math.floor(minutos / 60)}h`
  return { texto, atrasada: ms > LIMITE_ESPERA_MS }
}
