const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const numero = new Intl.NumberFormat('pt-BR')
const percentual = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 })

/** Valor do Postgres (`numeric` vem como string) → número; `null`, vazio ou inválido → `null`. */
export function paraNumero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : null
}

/** "R$ 1.234,50". */
export function formatarBRL(v: number): string {
  // Intl usa espaço não separável depois de "R$"; normaliza para o espaço comum (texto copiável e testes estáveis).
  return brl.format(v).replace(/\u00a0/g, ' ')
}

export function formatarInteiro(v: number): string {
  return numero.format(v)
}

/** Fração de 0 a 1 → "37,5%". */
export function formatarPercentual(fracao: number): string {
  return percentual.format(fracao).replace(/\u00a0/g, '')
}

/** Duração curta: "45 s", "4 min", "1 h 20 min", "3 h", "2 d 5 h". */
export function formatarDuracao(segundos: number): string {
  const s = Math.max(0, Math.round(segundos))
  if (s < 60) return `${s} s`
  const min = Math.floor(s / 60)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const restoMin = min % 60
  if (h < 24) return restoMin ? `${h} h ${restoMin} min` : `${h} h`
  const d = Math.floor(h / 24)
  const restoH = h % 24
  return restoH ? `${d} d ${restoH} h` : `${d} d`
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** "2026-12-08" → "08/12". */
export function diaCurto(dia: string): string {
  const [, m, d] = dia.split('-')
  return `${d}/${m}`
}

/** "2026-12-08" → "8 dez". */
export function diaPorExtenso(dia: string): string {
  const [, m, d] = dia.split('-')
  return `${Number(d)} ${MESES_CURTOS[Number(m) - 1] ?? ''}`
}
