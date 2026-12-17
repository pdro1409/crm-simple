import type { CSSProperties } from 'react'
import type { EtapaTipo } from '@/lib/tipos'

/** Paleta de etapas (check `etapas_cor_check` no banco). Cada nome tem o token `--color-etapa-<nome>` em `index.css`. */
export const PALETA_ETAPA = [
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
  'verde',
  'vermelho',
] as const

export type CorEtapa = (typeof PALETA_ETAPA)[number]

export const ROTULO_COR_ETAPA: Record<CorEtapa, string> = {
  azul: 'Azul',
  violeta: 'Violeta',
  ambar: 'Âmbar',
  ciano: 'Ciano',
  rosa: 'Rosa',
  indigo: 'Índigo',
  laranja: 'Laranja',
  teal: 'Verde-azulado',
  roxo: 'Roxo',
  celeste: 'Celeste',
  verde: 'Verde',
  vermelho: 'Vermelho',
}

export function ehCorEtapa(v: unknown): v is CorEtapa {
  return typeof v === 'string' && (PALETA_ETAPA as readonly string[]).includes(v)
}

/** Token CSS de uma cor da paleta, como `var(--color-etapa-azul)`. */
export const tokenCorEtapa = (cor: CorEtapa) => `var(--color-etapa-${cor})`

/**
 * Cor da etapa, como `var(--token)`, a partir de `etapas.cor`. Valor fora da paleta (dado antigo ou
 * cache de antes da coluna) cai na cor padrão do tipo: ganho verde, perdido vermelho, normal azul.
 */
export function corDaEtapa(cor: string | null | undefined, tipo: EtapaTipo = 'normal'): string {
  if (ehCorEtapa(cor)) return tokenCorEtapa(cor)
  return tokenCorEtapa(tipo === 'ganho' ? 'verde' : tipo === 'perdido' ? 'vermelho' : 'azul')
}

/** Mistura a cor com transparente (equivale ao hex com alfa: 22 ≈ 13%, 18 ≈ 9%). */
export function corTransparente(cor: string, porcentagem: number): string {
  return `color-mix(in srgb, ${cor} ${porcentagem}%, transparent)`
}

/**
 * Versão da cor para texto pequeno sobre o fundo suave (contraste AA): escurecida no tema claro e clareada no
 * escuro (`--color-etapa-texto-mistura` é preto no claro e branco no escuro).
 */
export function corEscura(cor: string): string {
  return `color-mix(in srgb, ${cor} 72%, var(--color-etapa-texto-mistura))`
}

/** Estilos derivados da cor da etapa, usados no cabeçalho e no card. */
export function estilosDaEtapa(cor: string) {
  return {
    bolinha: { backgroundColor: cor, boxShadow: `0 0 0 4px ${corTransparente(cor, 13)}` } satisfies CSSProperties,
    contagem: { backgroundColor: corTransparente(cor, 9), color: corEscura(cor) } satisfies CSSProperties,
    barra: { backgroundColor: cor } satisfies CSSProperties,
    destino: {
      borderColor: cor,
      boxShadow: `0 8px 24px -8px ${corTransparente(cor, 35)}`,
    } satisfies CSSProperties,
  }
}
