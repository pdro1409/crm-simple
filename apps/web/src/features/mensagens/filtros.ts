import { EMBED_PREVIA } from '@/lib/previas'

export type Aba = 'minhas' | 'sem_responsavel' | 'todas'

export type FiltrosInbox = {
  aba: Aba
  busca: string
  conexaoId: string | null
  tagId: string | null
}

export const FILTROS_INICIAIS: FiltrosInbox = { aba: 'todas', busca: '', conexaoId: null, tagId: null }

export const ROTULO_ABA: Record<Aba, string> = {
  minhas: 'Minhas',
  sem_responsavel: 'Sem responsável',
  todas: 'Todas',
}

/** Tira caracteres que quebram o filtro `or` do PostgREST. */
export function sanitizarBusca(texto: string): string {
  return texto
    .replace(/[,()*%\\:"'.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}

/** Interface mínima do builder do supabase-js usada pelos filtros (facilita teste). */
export interface ConsultaFiltravel<Q> {
  eq(coluna: string, valor: string): Q
  is(coluna: string, valor: null): Q
  or(filtros: string, opcoes?: { referencedTable?: string }): Q
}

export function aplicarFiltrosConversas<Q extends ConsultaFiltravel<Q>>(
  consulta: Q,
  filtros: FiltrosInbox,
  usuarioId: string,
): Q {
  let q = consulta
  if (filtros.aba === 'minhas') q = q.eq('responsavel_id', usuarioId)
  else if (filtros.aba === 'sem_responsavel') q = q.is('responsavel_id', null)

  if (filtros.conexaoId) q = q.eq('conexao_id', filtros.conexaoId)
  if (filtros.tagId) q = q.eq('lead.filtro.tag_id', filtros.tagId)

  const termo = sanitizarBusca(filtros.busca)
  if (termo) {
    const partes = [`nome.ilike.*${termo}*`]
    const digitos = termo.replace(/\D/g, '')
    if (digitos.length >= 2) partes.push(`telefone.like.*${digitos}*`)
    q = q.or(partes.join(','), { referencedTable: 'lead' })
  }
  return q
}

/** Select das conversas (com a prévia de `conversa_previas`); o embed `filtro` só existe quando há filtro por tag. */
export function selectConversas(comFiltroTag: boolean): string {
  const lead = `id, nome, telefone, foto_path, lead_tags(tag_id)${comFiltroTag ? ', filtro:lead_tags!inner(tag_id)' : ''}`
  return `id, lead_id, conexao_id, responsavel_id, nao_lidas, ultima_mensagem_em, ${EMBED_PREVIA}, lead:leads!inner(${lead})`
}

export function filtrosAtivos(f: FiltrosInbox): boolean {
  return Boolean(f.busca.trim() || f.conexaoId || f.tagId || f.aba !== 'todas')
}
