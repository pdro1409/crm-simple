import { ApiError, mensagemDeErro } from '@/lib/api'
import type { AgendadaStatus, MensagemAgendada } from '@/lib/tipos'

/** Igual à API: até 1 ano à frente. */
export const HORIZONTE_MS = 365 * 24 * 60 * 60_000

const dois = (n: number) => String(n).padStart(2, '0')
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

export type Atalho = { id: 'hora' | 'amanha' | 'segunda'; rotulo: string; quando: Date }

function as9(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0, 0, 0)
}

/** "Daqui a 1 hora" (minuto cheio), "Amanhã às 9h" e "Segunda às 9h" (a próxima segunda, nunca hoje). */
export function atalhosAgendamento(agora: Date): Atalho[] {
  const hora = new Date(agora.getTime() + 60 * 60_000)
  if (hora.getSeconds() || hora.getMilliseconds()) hora.setMinutes(hora.getMinutes() + 1, 0, 0)
  const amanha = as9(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + 1))
  const ate = (8 - agora.getDay()) % 7 || 7
  const segunda = as9(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() + ate))
  return [
    { id: 'hora', rotulo: 'Daqui a 1 hora', quando: hora },
    { id: 'amanha', rotulo: 'Amanhã às 9h', quando: amanha },
    { id: 'segunda', rotulo: 'Segunda às 9h', quando: segunda },
  ]
}

/** Erro do horário (`null` = válido): precisa estar no futuro e até 1 ano à frente. */
export function validarHorario(quando: Date | null, agora: Date): string | null {
  if (!quando || Number.isNaN(quando.getTime())) return 'Escolha a data e a hora.'
  if (quando.getTime() <= agora.getTime()) return 'Escolha um horário no futuro.'
  if (quando.getTime() > agora.getTime() + HORIZONTE_MS) return 'Dá para agendar até 1 ano à frente.'
  return null
}

/** Valor do `<input type="datetime-local">`, no fuso do navegador. */
export function paraCampoLocal(d: Date | null): string {
  if (!d) return ''
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}`
}

export function deCampoLocal(v: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v)
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]))
}

function inicioDia(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** "hoje 15:30", "amanhã 09:00", "seg 09:00" (até 6 dias), "12/01 09:00" ou "12/01/27 09:00". */
export function rotuloQuando(data: string | Date, agora: Date = new Date()): string {
  const d = typeof data === 'string' ? new Date(data) : data
  const hora = `${dois(d.getHours())}:${dois(d.getMinutes())}`
  const dias = Math.round((inicioDia(d) - inicioDia(agora)) / 86_400_000)
  if (dias === 0) return `hoje ${hora}`
  if (dias === 1) return `amanhã ${hora}`
  if (dias > 1 && dias < 7) return `${DIAS[d.getDay()]} ${hora}`
  const base = `${dois(d.getDate())}/${dois(d.getMonth() + 1)}`
  return d.getFullYear() === agora.getFullYear() ? `${base} ${hora}` : `${base}/${String(d.getFullYear()).slice(2)} ${hora}`
}

const ERROS: Record<string, string> = {
  horario_no_passado: 'Escolha um horário no futuro.',
  horario_distante: 'Dá para agendar até 1 ano à frente.',
  agendada_nao_pendente: 'Este agendamento já foi enviado ou cancelado.',
  texto_obrigatorio: 'Escreva a mensagem.',
}

/** Mensagem em português para os erros de agendamento (422/409 da API). */
export function mensagemErroAgendar(e: unknown): string {
  if (e instanceof ApiError && ERROS[e.codigo]) return ERROS[e.codigo]!
  return mensagemDeErro(e)
}

const ATIVOS: readonly AgendadaStatus[] = ['pendente', 'enviando']
/** Falhas ficam na lista por 24 h (sem nova tentativa automática, alguém precisa ver). */
export const JANELA_FALHAS_MS = 24 * 60 * 60_000

export function agendadaVisivel(a: Pick<MensagemAgendada, 'status' | 'tentado_em' | 'atualizado_em'>, agora: Date): boolean {
  if (ATIVOS.includes(a.status)) return true
  if (a.status !== 'falhou') return false
  const quando = new Date(a.tentado_em ?? a.atualizado_em).getTime()
  return agora.getTime() - quando < JANELA_FALHAS_MS
}

/** Pendentes por horário; falhas no fim. */
export function ordenarAgendadas<T extends Pick<MensagemAgendada, 'status' | 'agendada_para'>>(lista: T[]): T[] {
  return [...lista].sort((a, b) => {
    const fa = a.status === 'falhou' ? 1 : 0
    const fb = b.status === 'falhou' ? 1 : 0
    if (fa !== fb) return fa - fb
    return a.agendada_para.localeCompare(b.agendada_para)
  })
}

/** Faixa do chat: "2 mensagens agendadas · próxima amanhã 09:00" (+ " · 1 falhou"). `null` sem nada. */
export function resumoAgendadas(
  lista: Pick<MensagemAgendada, 'status' | 'agendada_para'>[],
  agora: Date,
): string | null {
  const ativas = ordenarAgendadas(lista.filter((a) => ATIVOS.includes(a.status)))
  const falhas = lista.filter((a) => a.status === 'falhou').length
  const partes: string[] = []
  if (ativas.length > 0) {
    partes.push(`${ativas.length} ${ativas.length === 1 ? 'mensagem agendada' : 'mensagens agendadas'}`)
    partes.push(`próxima ${rotuloQuando(ativas[0]!.agendada_para, agora)}`)
  }
  if (falhas > 0) partes.push(`${falhas} ${falhas === 1 ? 'falhou' : 'falharam'}`)
  return partes.length > 0 ? partes.join(' · ') : null
}
