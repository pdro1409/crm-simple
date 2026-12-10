/**
 * Períodos do Dashboard, sempre no fuso da conta (`America/Sao_Paulo`), independente do fuso do navegador.
 * Todo período é meio aberto: [início, fim). A API aceita no máximo 366 dias.
 */
export const FUSO = 'America/Sao_Paulo'
export const PERIODO_MAXIMO_DIAS = 366

export type Preset = 'hoje' | '7dias' | 'mes' | 'mes_passado' | 'personalizado'

export const PRESETS: { valor: Preset; rotulo: string }[] = [
  { valor: 'hoje', rotulo: 'Hoje' },
  { valor: '7dias', rotulo: '7 dias' },
  { valor: 'mes', rotulo: 'Este mês' },
  { valor: 'mes_passado', rotulo: 'Mês passado' },
  { valor: 'personalizado', rotulo: 'Personalizado' },
]

/** Data de calendário (mês de 1 a 12). */
export type Dia = { ano: number; mes: number; dia: number }

export type Periodo = { inicio: Date; fim: Date }

export type ResultadoPeriodo = { ok: true; periodo: Periodo } | { ok: false; erro: string }

const partesSP = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

/** Relógio de parede em SP do instante, como se fosse UTC (para medir a diferença de fuso). */
function paredeSP(instante: number): number {
  const p: Record<string, number> = {}
  for (const parte of partesSP.formatToParts(new Date(instante))) {
    if (parte.type !== 'literal') p[parte.type] = Number(parte.value)
  }
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour! % 24, p.minute!, p.second!)
}

/** Dia de calendário em SP do instante. */
export function diaEmSP(instante: Date): Dia {
  const d = new Date(paredeSP(instante.getTime()))
  return { ano: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate() }
}

/** Soma dias ao calendário (vira mês e ano sozinho). */
export function somarDias(d: Dia, dias: number): Dia {
  const x = new Date(Date.UTC(d.ano, d.mes - 1, d.dia + dias))
  return { ano: x.getUTCFullYear(), mes: x.getUTCMonth() + 1, dia: x.getUTCDate() }
}

/** Instante da meia-noite em SP do dia dado. */
export function inicioDoDiaSP(d: Dia): Date {
  const alvo = Date.UTC(d.ano, d.mes - 1, d.dia)
  // Duas passadas: a diferença de fuso pode mudar entre o palpite e o resultado (horário de verão antigo).
  let instante = alvo
  for (let i = 0; i < 2; i++) instante = alvo - (paredeSP(instante) - instante)
  return new Date(instante)
}

/** "AAAA-MM-DD" (valor do `<input type="date">`) → Dia; `null` se inválido. */
export function lerDia(texto: string): Dia | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto)
  if (!m) return null
  const d = { ano: Number(m[1]), mes: Number(m[2]), dia: Number(m[3]) }
  const volta = somarDias(d, 0)
  return volta.ano === d.ano && volta.mes === d.mes && volta.dia === d.dia ? d : null
}

const dois = (n: number) => String(n).padStart(2, '0')

/** Dia → "AAAA-MM-DD". */
export function textoDia(d: Dia): string {
  return `${d.ano}-${dois(d.mes)}-${dois(d.dia)}`
}

/** Período do preset na data `agora`. "Personalizado" usa `de` e `ate` (inclusive), no formato "AAAA-MM-DD". */
export function calcularPeriodo(preset: Preset, agora: Date, personalizado?: { de: string; ate: string }): ResultadoPeriodo {
  const hoje = diaEmSP(agora)
  const amanha = inicioDoDiaSP(somarDias(hoje, 1))
  const primeiroDoMes = { ano: hoje.ano, mes: hoje.mes, dia: 1 }
  switch (preset) {
    case 'hoje':
      return { ok: true, periodo: { inicio: inicioDoDiaSP(hoje), fim: amanha } }
    case '7dias':
      return { ok: true, periodo: { inicio: inicioDoDiaSP(somarDias(hoje, -6)), fim: amanha } }
    case 'mes':
      return { ok: true, periodo: { inicio: inicioDoDiaSP(primeiroDoMes), fim: amanha } }
    case 'mes_passado': {
      const ultimoDoAnterior = somarDias(primeiroDoMes, -1)
      return {
        ok: true,
        periodo: { inicio: inicioDoDiaSP({ ...ultimoDoAnterior, dia: 1 }), fim: inicioDoDiaSP(primeiroDoMes) },
      }
    }
    case 'personalizado': {
      const de = lerDia(personalizado?.de ?? '')
      const ate = lerDia(personalizado?.ate ?? '')
      if (!de || !ate) return { ok: false, erro: 'Escolha as duas datas' }
      const inicio = inicioDoDiaSP(de)
      const fim = inicioDoDiaSP(somarDias(ate, 1))
      if (fim.getTime() <= inicio.getTime()) return { ok: false, erro: 'Data final antes da inicial' }
      const dias = Math.round((Date.UTC(ate.ano, ate.mes - 1, ate.dia) - Date.UTC(de.ano, de.mes - 1, de.dia)) / 86_400_000) + 1
      if (dias > PERIODO_MAXIMO_DIAS) return { ok: false, erro: `Máximo de ${PERIODO_MAXIMO_DIAS} dias` }
      return { ok: true, periodo: { inicio, fim } }
    }
  }
}
