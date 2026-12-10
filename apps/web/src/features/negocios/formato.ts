import { nomeOuTelefone } from '@/lib/formato'
import type { EtapaTipo } from '@/lib/tipos'

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** "R$ 1.234,56". */
export function formatarBRL(valor: number): string {
  return brl.format(valor)
}

/** Soma em centavos (sem erro de ponto flutuante) e volta em reais. */
export function somarValores(valores: (number | null | undefined)[]): number {
  let centavos = 0
  for (const v of valores) if (typeof v === 'number' && Number.isFinite(v)) centavos += Math.round(v * 100)
  return centavos / 100
}

/** Maior valor aceito pela API (`numeric(14,2)`). */
export const VALOR_MAXIMO = 999_999_999_999.99

/**
 * Lê o valor digitado em reais: "1.234,56", "1234,5", "1234.56", "R$ 2.000". Vazio → `null` (apaga).
 * Inválido (letras, negativo, mais de 2 casas, acima do máximo) → `undefined`.
 */
export function lerValor(texto: string): number | null | undefined {
  const limpo = texto.replace(/R\$/gi, '').replace(/\s/g, '')
  if (!limpo) return null
  let normal: string
  if (limpo.includes(',')) {
    // Vírgula decimal; pontos são milhar.
    if (!/^\d{1,3}(\.\d{3})*(,\d{0,2})?$|^\d+(,\d{0,2})?$/.test(limpo)) return undefined
    normal = limpo.replace(/\./g, '').replace(',', '.')
  } else if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) {
    // "2.000" = dois mil.
    normal = limpo.replace(/\./g, '')
  } else {
    if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return undefined
    normal = limpo
  }
  const n = Number(normal)
  if (!Number.isFinite(n) || n < 0 || n > VALOR_MAXIMO) return undefined
  return Math.round(n * 100) / 100
}

/** Valor no campo de edição: "1234,56" (sem milhar, para editar fácil). */
export function valorParaEdicao(valor: number | null): string {
  if (valor === null) return ''
  return valor.toFixed(2).replace('.', ',').replace(/,00$/, '')
}

export const ERRO_VALOR = 'Valor inválido. Ex.: 1.500,00'

export type Situacao = 'aberto' | 'ganho' | 'perdido'

export function situacaoDaEtapa(tipo: EtapaTipo): Situacao {
  return tipo === 'normal' ? 'aberto' : tipo
}

export const ROTULO_SITUACAO: Record<Situacao, string> = { aberto: 'Aberto', ganho: 'Ganho', perdido: 'Perdido' }

/** Título do card e do painel: o do negócio ou, vazio, o nome do lead (ou o telefone). */
export function tituloDoNegocio(
  titulo: string | null | undefined,
  lead: { nome: string | null; telefone: string } | null | undefined,
): string {
  if (titulo?.trim()) return titulo.trim()
  return lead ? nomeOuTelefone(lead.nome, lead.telefone) : 'Negócio'
}
