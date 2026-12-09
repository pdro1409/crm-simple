/** Aniversário do lead: a data de referência é sempre a de São Paulo, qualquer que seja o fuso do navegador. */
export const FUSO_ANIVERSARIO = 'America/Sao_Paulo'

export type DiaCivil = { dia: number; mes: number; ano: number; diaSemana: number }

const SEMANA: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
const formatador = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO_ANIVERSARIO,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
})

/** Dia, mês, ano e dia da semana (0 = domingo) do instante `agora` em São Paulo. */
export function diaEmSaoPaulo(agora: Date = new Date()): DiaCivil {
  const partes = Object.fromEntries(formatador.formatToParts(agora).map((p) => [p.type, p.value]))
  return {
    dia: Number(partes.day),
    mes: Number(partes.month),
    ano: Number(partes.year),
    diaSemana: SEMANA[partes.weekday ?? 'Sun'] ?? 0,
  }
}

export function ehBissexto(ano: number): boolean {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0
}

export function diasNoMes(mes: number, ano: number | null): number {
  if (mes === 2) return ano === null || ehBissexto(ano) ? 29 : 28
  return [4, 6, 9, 11].includes(mes) ? 30 : 31
}

/** O dia civil `data` é aniversário de quem nasceu em dia/mês? 29/02 conta em 28/02 nos anos não bissextos. */
export function fazAniversarioEm(dia: number, mes: number, data: Pick<DiaCivil, 'dia' | 'mes' | 'ano'>): boolean {
  if (dia === data.dia && mes === data.mes) return true
  return dia === 29 && mes === 2 && data.mes === 2 && data.dia === 28 && !ehBissexto(data.ano)
}

export function aniversarioHoje(
  dia: number | null | undefined,
  mes: number | null | undefined,
  agora: Date = new Date(),
): boolean {
  if (!dia || !mes) return false
  return fazAniversarioEm(dia, mes, diaEmSaoPaulo(agora))
}

export type PeriodoAniversario = 'hoje' | 'semana' | 'mes'

/** Código mês * 100 + dia (campo calculado `aniversario_md`, a mesma expressão do índice `leads_aniversario_idx`). */
export const codigoMd = (dia: number, mes: number) => mes * 100 + dia

/**
 * Códigos `aniversario_md` de quem faz aniversário no período, em São Paulo.
 * Semana = domingo a sábado da semana de hoje; mês = o mês de hoje inteiro.
 * Em ano não bissexto, 28/02 no período inclui quem nasceu em 29/02.
 */
export function codigosDoPeriodo(periodo: PeriodoAniversario, agora: Date = new Date()): number[] {
  const hoje = diaEmSaoPaulo(agora)
  if (periodo === 'mes') {
    return Array.from({ length: 31 }, (_, i) => codigoMd(i + 1, hoje.mes)).filter(
      (c) => c % 100 <= diasNoMes(hoje.mes, null),
    )
  }
  const base = Date.UTC(hoje.ano, hoje.mes - 1, hoje.dia)
  const inicio = periodo === 'hoje' ? 0 : -hoje.diaSemana
  const fim = periodo === 'hoje' ? 0 : 6 - hoje.diaSemana
  const codigos: number[] = []
  for (let i = inicio; i <= fim; i++) {
    const d = new Date(base + i * 86_400_000)
    const dia = d.getUTCDate()
    const mes = d.getUTCMonth() + 1
    codigos.push(codigoMd(dia, mes))
    if (dia === 28 && mes === 2 && !ehBissexto(d.getUTCFullYear())) codigos.push(codigoMd(29, 2))
  }
  return codigos
}

/** Idade em anos completos em São Paulo (29/02 completa ano em 28/02 nos anos não bissextos). */
export function idade(dia: number, mes: number, ano: number, agora: Date = new Date()): number {
  const hoje = diaEmSaoPaulo(agora)
  let anos = hoje.ano - ano
  const diaEfetivo = dia === 29 && mes === 2 && !ehBissexto(hoje.ano) ? 28 : dia
  if (hoje.mes < mes || (hoje.mes === mes && hoje.dia < diaEfetivo)) anos -= 1
  return Math.max(0, anos)
}

const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]

/** "12 de março" ou "12 de março de 1990 (36 anos)". */
export function textoAniversario(dia: number, mes: number, ano: number | null | undefined, agora: Date = new Date()): string {
  const base = `${dia} de ${MESES[mes - 1] ?? ''}`
  if (!ano) return base
  const anos = idade(dia, mes, ano, agora)
  return `${base} de ${ano} (${anos} ${anos === 1 ? 'ano' : 'anos'})`
}

/** "12/03" ou "12/03/1990", para o campo de edição. */
export function aniversarioParaEdicao(dia: number, mes: number, ano: number | null | undefined): string {
  const dois = (n: number) => String(n).padStart(2, '0')
  return ano ? `${dois(dia)}/${dois(mes)}/${ano}` : `${dois(dia)}/${dois(mes)}`
}

export type Aniversario = { dia: number; mes: number; ano: number | null }

/**
 * Lê "12/03", "12/3", "12/03/1990" (também com "-" ou "."). Devolve o erro em português quando não dá.
 * O ano não pode ser futuro nem antes de 1900; 29/02 com ano só em ano bissexto.
 */
export function lerAniversario(texto: string, agora: Date = new Date()): Aniversario | { erro: string } {
  const m = /^\s*(\d{1,2})\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{4}))?\s*$/.exec(texto)
  if (!m) return { erro: 'Use dd/mm ou dd/mm/aaaa.' }
  const dia = Number(m[1])
  const mes = Number(m[2])
  const ano = m[3] ? Number(m[3]) : null
  if (mes < 1 || mes > 12) return { erro: 'Mês inválido.' }
  if (ano !== null && (ano < 1900 || ano > diaEmSaoPaulo(agora).ano)) return { erro: 'Ano inválido.' }
  if (dia < 1 || dia > diasNoMes(mes, ano)) return { erro: 'Essa data não existe.' }
  return { dia, mes, ano }
}
