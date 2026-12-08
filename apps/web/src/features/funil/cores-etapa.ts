import type { CSSProperties } from 'react'
import type { EtapaTipo } from '@/lib/tipos'

/** Quantas cores a paleta de etapas tem (`--color-etapa-1` … `--color-etapa-10` em `index.css`). */
export const TOTAL_CORES_ETAPA = 10

/**
 * Cor da etapa, como `var(--token)`. Não há coluna de cor no banco: a cor vem da posição
 * da etapa no funil (0 = primeira), e ganho/perdido usam sucesso/perigo.
 */
export function corDaEtapa(tipo: EtapaTipo, indice: number): string {
  if (tipo === 'ganho') return 'var(--color-sucesso)'
  if (tipo === 'perdido') return 'var(--color-perigo)'
  const i = Number.isFinite(indice) && indice >= 0 ? Math.floor(indice) : 0
  return `var(--color-etapa-${(i % TOTAL_CORES_ETAPA) + 1})`
}

/** Mistura a cor com transparente (equivale ao hex com alfa: 22 ≈ 13%, 18 ≈ 9%). */
export function corTransparente(cor: string, porcentagem: number): string {
  return `color-mix(in srgb, ${cor} ${porcentagem}%, transparent)`
}

/** Versão escura da cor, para texto pequeno sobre o fundo suave (contraste AA). */
export function corEscura(cor: string): string {
  return `color-mix(in srgb, ${cor} 72%, black)`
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
