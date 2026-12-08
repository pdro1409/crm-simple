import type { EtapaTipo } from '@/lib/tipos'

/** Cor de cada tipo de etapa (faixa da coluna, ponto no editor). */
export const COR_TIPO: Record<EtapaTipo, string> = {
  normal: 'bg-etapa-normal',
  ganho: 'bg-etapa-ganho',
  perdido: 'bg-etapa-perdido',
}

export const ROTULO_TIPO: Record<EtapaTipo, string> = { normal: 'Normal', ganho: 'Ganho', perdido: 'Perdido' }
