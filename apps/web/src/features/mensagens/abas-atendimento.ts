import { Archive, Bot, CircleCheck, Clock, FolderClock, Inbox, TriangleAlert, type LucideIcon } from 'lucide-react'

/**
 * Abas da lista de conversas (docs/plano-fechar-conversas.md, "Abas da lista"). Exclusivas entre si, menos
 * "Com falha", que se sobrepõe às outras (só não entra conversa arquivada).
 */
export type AbaAtendimento =
  | 'em_atendimento'
  | 'na_fila'
  | 'em_espera'
  | 'em_automacao'
  | 'finalizadas'
  | 'com_falha'
  | 'arquivadas'

/** Escopo do título "Aba ▾": as conversas do usuário ou todas as que ele vê. */
export type Escopo = 'minhas' | 'todas'

export const ABA_PADRAO: AbaAtendimento = 'em_atendimento'

/** Ordem visual da fileira (a do print). */
export const ORDEM_ABAS: readonly AbaAtendimento[] = [
  'em_atendimento',
  'na_fila',
  'em_espera',
  'em_automacao',
  'finalizadas',
  'com_falha',
  'arquivadas',
]

export const ROTULO_ABA: Record<AbaAtendimento, string> = {
  em_atendimento: 'Em atendimento',
  na_fila: 'Na fila',
  em_espera: 'Em espera',
  em_automacao: 'Em automação',
  finalizadas: 'Finalizadas',
  com_falha: 'Com falha',
  arquivadas: 'Arquivadas',
}

export const ICONE_ABA: Record<AbaAtendimento, LucideIcon> = {
  em_atendimento: Inbox,
  na_fila: Clock,
  em_espera: FolderClock,
  em_automacao: Bot,
  finalizadas: CircleCheck,
  com_falha: TriangleAlert,
  arquivadas: Archive,
}

export const ROTULO_ESCOPO: Record<Escopo, string> = {
  minhas: 'Minhas',
  todas: 'Todas',
}

/** Lista vazia de cada aba. */
export const VAZIO_ABA: Record<AbaAtendimento, string> = {
  em_atendimento: 'Nenhuma conversa em atendimento',
  na_fila: 'Nenhuma conversa na fila',
  em_espera: 'Nenhuma conversa em espera',
  em_automacao: 'Nenhuma conversa em automação',
  finalizadas: 'Nenhuma conversa finalizada',
  com_falha: 'Nenhuma conversa com falha',
  arquivadas: 'Nenhuma conversa arquivada',
}

export function ehAba(v: string | null | undefined): v is AbaAtendimento {
  return Boolean(v && (ORDEM_ABAS as readonly string[]).includes(v))
}

/**
 * "Minhas" vale nas abas em que a conversa tem dono. Na fila e Em automação são sem responsável por definição (o
 * plano tira o escopo delas). Em Finalizadas e Arquivadas o dono é o último responsável (`ultimo_responsavel_id`,
 * gravado ao finalizar e ao arquivar): é também quem as vê sem `conversas.ver_todas` (plano, item 9b).
 */
export function escopoSeAplica(aba: AbaAtendimento): boolean {
  return aba !== 'na_fila' && aba !== 'em_automacao'
}

/** "Finalizar todas desta aba": só nas abas com conversas abertas ou em espera. */
export function abaFinalizavel(aba: AbaAtendimento): boolean {
  return aba !== 'finalizadas' && aba !== 'arquivadas'
}

/** Builder mínimo do supabase-js usado pelo filtro da aba (facilita teste). */
export interface ConsultaAba<Q> {
  eq(coluna: string, valor: string | boolean): Q
  neq(coluna: string, valor: string): Q
  is(coluna: string, valor: null): Q
  not(coluna: string, operador: string, valor: null): Q
  or(filtros: string): Q
}

/**
 * Filtro da aba nas colunas de `conversas` (situacao, responsavel_id, em_automacao, com_falha), mais o escopo
 * "Minhas" onde ele se aplica. Puro: o mesmo para a lista, os contadores e as ações em massa.
 *
 * "Minhas" em Em espera = as do usuário e as sem responsável: uma conversa da fila colocada em espera não tem dono
 * e sumiria de todas as abas para quem só tem "Minhas" (sem `conversas.ver_todas`). Em atendimento sempre tem
 * responsável, então lá é só `responsavel_id = eu`. Finalizadas e Arquivadas: `ultimo_responsavel_id = eu`. Com
 * falha mistura as duas regras: aberta/em espera minha ou sem responsável, ou finalizada com último responsável eu.
 */
export function aplicarAba<Q extends ConsultaAba<Q>>(consulta: Q, aba: AbaAtendimento, escopo: Escopo, usuarioId: string): Q {
  let q = consulta
  switch (aba) {
    case 'arquivadas':
      q = q.eq('situacao', 'arquivada')
      break
    case 'finalizadas':
      q = q.eq('situacao', 'finalizada')
      break
    case 'em_espera':
      q = q.eq('situacao', 'em_espera')
      break
    case 'em_automacao':
      q = q.eq('situacao', 'aberta').is('responsavel_id', null).eq('em_automacao', true)
      break
    case 'em_atendimento':
      q = q.eq('situacao', 'aberta').not('responsavel_id', 'is', null)
      break
    case 'na_fila':
      q = q.eq('situacao', 'aberta').is('responsavel_id', null).eq('em_automacao', false)
      break
    case 'com_falha':
      q = q.eq('com_falha', true).neq('situacao', 'arquivada')
      break
  }
  if (escopo === 'minhas' && escopoSeAplica(aba)) {
    if (aba === 'em_atendimento') q = q.eq('responsavel_id', usuarioId)
    else if (aba === 'finalizadas' || aba === 'arquivadas') q = q.eq('ultimo_responsavel_id', usuarioId)
    else if (aba === 'em_espera') q = q.or(`responsavel_id.eq.${usuarioId},responsavel_id.is.null`)
    else {
      q = q.or(
        `responsavel_id.eq.${usuarioId},and(responsavel_id.is.null,situacao.neq.finalizada),` +
          `and(situacao.eq.finalizada,ultimo_responsavel_id.eq.${usuarioId})`,
      )
    }
  }
  return q
}

/** Número curto da aba-ícone: '999', '1,2k', '12k'. */
export function contadorCurto(n: number): string {
  if (n < 1000) return String(n)
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace('.0', '').replace('.', ',')}k`
  return `${Math.floor(n / 1000)}k`
}
