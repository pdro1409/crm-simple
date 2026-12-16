import {
  Archive,
  ArchiveRestore,
  CircleCheck,
  FolderClock,
  MessageSquarePlus,
  Play,
  RotateCcw,
  TimerOff,
  UserRoundCog,
  type LucideIcon,
} from 'lucide-react'
import { dataHora } from '@/lib/formato'
import type { Database } from '@/lib/tipos-db'

export type TipoEventoConversa = Database['public']['Enums']['conversa_evento_tipo']

/** Linha de `conversa_eventos` (o que o front usa). */
export type EventoConversa = {
  id: string
  conversa_id: string
  lead_id: string
  tipo: TipoEventoConversa
  usuario_id: string | null
  dados: unknown
  criado_em: string
}

/** Pedaço do texto: texto corrido ou nome/valor em destaque (negrito no chat, azul na ficha). */
export type ParteTexto = string | { destaque: string }

export type DescricaoEvento = { partes: ParteTexto[]; icone: LucideIcon }

export type ContextoEvento = {
  /** Nome do membro (id → nome); `null` para quem saiu da conta. */
  nomeMembro: (usuarioId: string) => string | null
  /**
   * Nome da conexão da conversa. Com ele, a troca de atendente vira "Atendente da conversa da conexão X alterado
   * para Y" (ficha, que junta as conversas de todos os números); sem ele, "Atendente alterado para Y" (chat).
   */
  conexao?: string | null
}

type Dados = {
  numero?: number | string
  motivo?: string
  espera_ate?: string | null
  responsavel_para?: string | null
}

function dadosDe(e: EventoConversa): Dados {
  return e.dados && typeof e.dados === 'object' ? (e.dados as Dados) : {}
}

/** Quem fez: o membro, "Ex-atendente" (saiu da conta) ou "Automação" (sem usuário). */
function autor(e: EventoConversa, ctx: ContextoEvento): string {
  if (!e.usuario_id) return 'Automação'
  return ctx.nomeMembro(e.usuario_id) ?? 'Ex-atendente'
}

/**
 * Evento de atendimento → texto do aviso no chat e do histórico da ficha. Puro. `null` = não mostra (abertura de
 * atendimento criada pela migração).
 */
export function descreverEvento(e: EventoConversa, ctx: ContextoEvento): DescricaoEvento | null {
  const d = dadosDe(e)
  const numero = d.numero != null ? `#${d.numero}` : ''
  const quem = { destaque: autor(e, ctx) }
  switch (e.tipo) {
    case 'atendimento_iniciado':
      if (d.motivo === 'migracao') return null
      return { partes: [numero ? `Atendimento ${numero} iniciado` : 'Atendimento iniciado'], icone: MessageSquarePlus }
    case 'atendimento_finalizado':
      return { partes: [quem, ` finalizou o atendimento ${numero}`.trimEnd()], icone: CircleCheck }
    case 'espera_iniciada':
      return {
        partes: d.espera_ate ? [quem, ' colocou em espera até ', { destaque: dataHora(d.espera_ate) }] : [quem, ' colocou em espera'],
        icone: FolderClock,
      }
    case 'espera_encerrada':
      return { partes: [d.motivo === 'lead_escreveu' ? 'Espera encerrada · o lead respondeu' : 'Espera encerrada'], icone: TimerOff }
    case 'retomada':
      if (!e.usuario_id) return { partes: [d.motivo === 'celular' ? 'Atendimento retomado pelo celular' : 'Atendimento retomado'], icone: Play }
      return { partes: [quem, ' retomou o atendimento'], icone: Play }
    case 'arquivada':
      return { partes: [quem, ' arquivou a conversa'], icone: Archive }
    case 'desarquivada':
      return { partes: [quem, ' desarquivou a conversa'], icone: ArchiveRestore }
    case 'reaberto':
      return { partes: [quem, ` reabriu o atendimento ${numero}`.trimEnd()], icone: RotateCcw }
    case 'atendente_alterado': {
      const para = d.responsavel_para ? (ctx.nomeMembro(d.responsavel_para) ?? 'Ex-atendente') : null
      const inicio = ctx.conexao ? ['Atendente da conversa da conexão ', { destaque: ctx.conexao }, ' '] : ['Atendente ']
      return {
        partes: para ? [...inicio, 'alterado para ', { destaque: para }] : [...inicio, 'removido'],
        icone: UserRoundCog,
      }
    }
    default:
      return null
  }
}

/** Texto corrido (sem destaque), para leitores de tela e testes. */
export function textoDasPartes(partes: readonly ParteTexto[]): string {
  return partes.map((p) => (typeof p === 'string' ? p : p.destaque)).join('')
}

/** Prazo da espera encerrada pelo agendador (o som de alerta toca para o responsável). */
export function esperaEncerradaPorPrazo(e: Pick<EventoConversa, 'tipo' | 'dados'>): boolean {
  return e.tipo === 'espera_encerrada' && dadosDe(e as EventoConversa).motivo === 'prazo'
}
