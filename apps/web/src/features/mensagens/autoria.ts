import type { Mensagem } from '@/lib/tipos'
import { ehTemporaria } from './reconciliar-mensagens'

/**
 * Quem enviou cada bolha enviada. O autor vem de `mensagens.origem` + `mensagens.enviado_por`
 * (preenchido por `registrar_mensagem_enviada` com quem enviou, ou com quem agendou no envio agendado).
 *  - `crm`: o atendente (`enviado_por`). Assinada, o nome já aparece na assinatura e não se repete.
 *  - `automacao`: "Automação".
 *  - `fora_horario`: resposta automática fora do horário comercial, "⏰ Fora do horário".
 *  - `celular`: eco do WhatsApp sem correspondência no CRM, "Pelo celular".
 */

type MensagemAutoria = Pick<Mensagem, 'id' | 'direcao' | 'origem' | 'enviado_por' | 'assinatura'>

export type ContextoAutoria = {
  euId: string
  nomeMembro: (usuarioId: string) => string | null
  /** Membros da conta já carregados; antes disso, ninguém vira "Ex-atendente". */
  membrosCarregados: boolean
}

export type RotuloAutor = { tipo: 'membro' | 'ex' | 'automacao' | 'fora_horario' | 'celular'; texto: string }

export const TEXTO_FORA_HORARIO = '⏰ Fora do horário'

export const TEXTO_EX_ATENDENTE = 'Ex-atendente'

/** A bolha otimista ainda não tem `enviado_por`: é sempre de quem está enviando. */
function quemEnviou(m: MensagemAutoria, euId: string): string | null {
  return m.enviado_por ?? (ehTemporaria(m.id) ? euId : null)
}

/** Chave do autor para o agrupamento: bolhas seguidas com a mesma chave formam um grupo. */
export function chaveAutor(m: MensagemAutoria, euId: string): string {
  if (m.direcao === 'entrada') return 'lead'
  if (m.origem === 'crm') return `crm:${quemEnviou(m, euId) ?? '-'}`
  return m.origem
}

/** Nome do autor na linha da hora (última bolha enviada do bloco); null quando não há o que mostrar. */
export function rotuloAutor(m: MensagemAutoria, ctx: ContextoAutoria): RotuloAutor | null {
  if (m.direcao !== 'saida') return null
  if (m.origem === 'automacao') return { tipo: 'automacao', texto: 'Automação' }
  if (m.origem === 'fora_horario') return { tipo: 'fora_horario', texto: TEXTO_FORA_HORARIO }
  if (m.origem === 'celular') return { tipo: 'celular', texto: 'Pelo celular' }
  if (m.origem !== 'crm' || m.assinatura) return null
  const usuarioId = quemEnviou(m, ctx.euId)
  const nome = usuarioId ? ctx.nomeMembro(usuarioId) : null
  if (nome) return { tipo: 'membro', texto: nome }
  return ctx.membrosCarregados ? { tipo: 'ex', texto: TEXTO_EX_ATENDENTE } : null
}

/** O que vai no lugar da foto, ao lado da última bolha enviada de um bloco. */
export type AvatarAutor =
  | { tipo: 'membro'; usuarioId: string }
  | { tipo: 'ex' | 'automacao' | 'fora_horario' | 'celular' }

/** Foto do atendente (mesmo com a mensagem assinada) ou o ícone da origem; null enquanto os membros carregam. */
export function avatarAutor(m: MensagemAutoria, ctx: ContextoAutoria): AvatarAutor | null {
  if (m.direcao !== 'saida') return null
  if (m.origem === 'automacao' || m.origem === 'fora_horario' || m.origem === 'celular') return { tipo: m.origem }
  if (m.origem !== 'crm') return null
  const usuarioId = quemEnviou(m, ctx.euId)
  if (usuarioId && ctx.nomeMembro(usuarioId)) return { tipo: 'membro', usuarioId }
  return ctx.membrosCarregados ? { tipo: 'ex' } : null
}
