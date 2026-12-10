import type { EtapaComCor } from './Quadro'

export type LinhaGrafico = {
  etapa: EtapaComCor
  total: number
  /** Negócios na etapa seguinte ÷ negócios nesta; `null` na última etapa ou quando esta tem 0. */
  taxa: number | null
}

/** Uma linha por etapa, na ordem do funil, com a taxa de passagem para a seguinte. */
export function linhasGrafico(etapas: EtapaComCor[], contagens: Record<string, number>): LinhaGrafico[] {
  return etapas.map((etapa, i) => {
    const total = contagens[etapa.id] ?? 0
    const proxima = etapas[i + 1]
    const taxa = proxima && total > 0 ? (contagens[proxima.id] ?? 0) / total : null
    return { etapa, total, taxa }
  })
}

const porcentagem = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 })

/** "62,5%"; "—" sem taxa (divisão por zero). */
export function formatarTaxa(taxa: number | null): string {
  return taxa === null || !Number.isFinite(taxa) ? '—' : porcentagem.format(taxa)
}

