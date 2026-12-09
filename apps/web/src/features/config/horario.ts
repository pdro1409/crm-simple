/** Horário comercial: conversão entre banco, formulário e API, e validação. Lógica pura. */

/** Linha de `horarios_comerciais` (`inicio`/`fim` como `time`: "08:00:00", fim pode ser "24:00:00"). */
export type LinhaHorario = { dia_semana: number; inicio: string; fim: string }

/** Faixa no formato do `PUT /api/horario-comercial` (e da resposta). */
export type FaixaApi = { diaSemana: number; inicio: string; fim: string }

export type Faixa = { inicio: string; fim: string }
export type DiaHorario = { diaSemana: number; aberto: boolean; faixas: Faixa[] }
/** Sempre 7 dias, na ordem seg → dom. */
export type EstadoHorario = DiaHorario[]

export type ErroFaixa = 'fim_antes' | 'sobreposicao' | null

/** 0 = domingo … 6 = sábado; a tela mostra de segunda a domingo. */
export const DIAS: { diaSemana: number; nome: string }[] = [
  { diaSemana: 1, nome: 'Segunda' },
  { diaSemana: 2, nome: 'Terça' },
  { diaSemana: 3, nome: 'Quarta' },
  { diaSemana: 4, nome: 'Quinta' },
  { diaSemana: 5, nome: 'Sexta' },
  { diaSemana: 6, nome: 'Sábado' },
  { diaSemana: 0, nome: 'Domingo' },
]

export const FAIXA_PADRAO: Faixa = { inicio: '08:00', fim: '18:00' }
export const MAX_FAIXAS = 100
export const MENSAGEM_ERRO: Record<Exclude<ErroFaixa, null>, string> = {
  fim_antes: 'Fim antes do início',
  sobreposicao: 'Faixas se sobrepõem',
}

/** Seg–sex 08:00–18:00, sáb e dom fechados. */
export const PADRAO: EstadoHorario = DIAS.map(({ diaSemana }) => {
  const util = diaSemana >= 1 && diaSemana <= 5
  return { diaSemana, aberto: util, faixas: util ? [{ ...FAIXA_PADRAO }] : [] }
})

/** "08:00:00" → "08:00"; "24:00:00" → "24:00". */
export function normalizarHora(hora: string): string {
  return hora.slice(0, 5)
}

/** "HH:MM" → minutos desde 00:00 (24:00 = 1440). */
export function emMinutos(hora: string): number {
  const [h, m] = hora.split(':').map(Number)
  return h * 60 + m
}

export function deMinutos(minutos: number): string {
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function deLinhas(linhas: LinhaHorario[]): EstadoHorario {
  return DIAS.map(({ diaSemana }) => {
    const faixas = linhas
      .filter((l) => l.dia_semana === diaSemana)
      .map((l) => ({ inicio: normalizarHora(l.inicio), fim: normalizarHora(l.fim) }))
      .sort((a, b) => emMinutos(a.inicio) - emMinutos(b.inicio))
    return { diaSemana, aberto: faixas.length > 0, faixas }
  })
}

/** Resposta do PUT → linhas no formato do banco (para o cache da query). */
export function linhasDeFaixas(faixas: FaixaApi[]): LinhaHorario[] {
  return faixas.map((f) => ({ dia_semana: f.diaSemana, inicio: f.inicio, fim: f.fim }))
}

/** Só dias abertos, ordenadas por dia (seg → dom) e início. */
export function paraFaixas(estado: EstadoHorario): FaixaApi[] {
  return estado.flatMap((d) =>
    d.aberto
      ? [...d.faixas]
          .sort((a, b) => emMinutos(a.inicio) - emMinutos(b.inicio))
          .map((f) => ({ diaSemana: d.diaSemana, inicio: f.inicio, fim: f.fim }))
      : [],
  )
}

/** Erro de cada faixa do dia, na mesma ordem. Faixas que só se tocam (12:00–14:00 e 14:00–18:00) não se sobrepõem. */
export function validarDia(faixas: Faixa[]): ErroFaixa[] {
  const mins = faixas.map((f) => ({ ini: emMinutos(f.inicio), fim: emMinutos(f.fim) }))
  return mins.map((a, i) => {
    if (a.fim <= a.ini) return 'fim_antes'
    const sobrepoe = mins.some((b, j) => j !== i && b.fim > b.ini && a.ini < b.fim && b.ini < a.fim)
    return sobrepoe ? 'sobreposicao' : null
  })
}

export function temErro(estado: EstadoHorario): boolean {
  return estado.some((d) => d.aberto && validarDia(d.faixas).some(Boolean))
}

/** Iguais no que vai para o banco (faixas de dia fechado não contam). */
export function iguais(a: EstadoHorario, b: EstadoHorario): boolean {
  return JSON.stringify(paraFaixas(a)) === JSON.stringify(paraFaixas(b))
}

/** Nova faixa logo depois da última (2 h, até 24:00); sem faixas, 08:00–18:00. */
export function proximaFaixa(faixas: Faixa[]): Faixa {
  const ultima = faixas[faixas.length - 1]
  if (!ultima) return { ...FAIXA_PADRAO }
  const ini = Math.min(emMinutos(ultima.fim), 1410)
  return { inicio: deMinutos(ini), fim: deMinutos(Math.min(ini + 120, 1440)) }
}

/** Opções de hora em passos de 30 min; inclui `atual` se estiver fora da grade (ex.: 08:15 vindo do banco). */
export function opcoesHora(tipo: 'inicio' | 'fim', atual?: string): string[] {
  const opcoes: string[] = []
  for (let m = tipo === 'inicio' ? 0 : 30; m <= (tipo === 'inicio' ? 1410 : 1440); m += 30) opcoes.push(deMinutos(m))
  if (atual && !opcoes.includes(atual)) {
    opcoes.push(atual)
    opcoes.sort((a, b) => emMinutos(a) - emMinutos(b))
  }
  return opcoes
}
