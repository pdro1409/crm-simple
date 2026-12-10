import { z } from 'zod';
import type { Database } from './db/tipos.js';

type TipoEtapa = Database['public']['Enums']['etapa_tipo'];

/**
 * Rotação das etapas normais, na ordem de --color-etapa-1..10 de antes da coluna `etapas.cor`
 * (blue, violet, amber, cyan, pink, indigo, orange, teal, fuchsia, sky). Igual a `cor_padrao_etapa` no banco.
 */
export const ROTACAO_CORES_ETAPA = [
  'azul',
  'violeta',
  'ambar',
  'ciano',
  'rosa',
  'indigo',
  'laranja',
  'teal',
  'roxo',
  'celeste',
] as const;

/** Paleta de etapas (check `etapas_cor_check`). O front usa o token CSS `--color-etapa-<nome>`. */
export const PALETA_ETAPA = [...ROTACAO_CORES_ETAPA, 'verde', 'vermelho'] as const;

export const corEtapa = z.enum(PALETA_ETAPA);
export type CorEtapa = z.infer<typeof corEtapa>;

/** Cor padrão de uma etapa: ganho → verde, perdido → vermelho, normal pela rotação no índice (0-based) no funil. */
export function corPadraoEtapa(tipo: TipoEtapa, indice: number): CorEtapa {
  if (tipo === 'ganho') return 'verde';
  if (tipo === 'perdido') return 'vermelho';
  const i = Number.isFinite(indice) && indice >= 0 ? Math.floor(indice) : 0;
  return ROTACAO_CORES_ETAPA[i % ROTACAO_CORES_ETAPA.length]!;
}
