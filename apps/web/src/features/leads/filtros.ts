import { codigosDoPeriodo, type PeriodoAniversario } from '../ficha/aniversario'
import { documentoDaBusca, partesBuscaLead } from '../mensagens/filtros'

export const TAMANHO_PAGINA = 50

export type Periodo = 'todos' | 'hoje' | '7d' | '30d' | '90d'
export type Ordem = 'ultima_mensagem' | 'cadastro'
/** Aniversariantes (data de São Paulo): hoje, esta semana (domingo a sábado) ou este mês. */
export type FiltroAniversario = 'todos' | PeriodoAniversario

export type FiltrosLeads = {
  busca: string
  /** Funil inteiro (ignorado quando há etapa). */
  funilId: string | null
  etapaId: string | null
  tagId: string | null
  periodo: Periodo
  aniversario: FiltroAniversario
  ordem: Ordem
}

export const FILTROS_INICIAIS: FiltrosLeads = {
  busca: '',
  funilId: null,
  etapaId: null,
  tagId: null,
  periodo: 'todos',
  aniversario: 'todos',
  ordem: 'ultima_mensagem',
}

export const ROTULO_PERIODO: Record<Periodo, string> = {
  todos: 'Todo o período',
  hoje: 'Hoje',
  '7d': 'Últimos 7 dias',
  '30d': 'Últimos 30 dias',
  '90d': 'Últimos 90 dias',
}

export const ROTULO_ANIVERSARIO: Record<FiltroAniversario, string> = {
  todos: 'Aniversariantes',
  hoje: 'Aniversário hoje',
  semana: 'Aniversário esta semana',
  mes: 'Aniversário este mês',
}

export const ROTULO_ORDEM: Record<Ordem, string> = {
  ultima_mensagem: 'Última mensagem',
  cadastro: 'Cadastro',
}

const DIAS_PERIODO: Record<Exclude<Periodo, 'todos'>, number> = { hoje: 1, '7d': 7, '30d': 30, '90d': 90 }

/** Início (00:00 local) do período, contando hoje como o primeiro dia. `null` = sem limite. */
export function inicioDoPeriodo(periodo: Periodo, agora: Date): Date | null {
  if (periodo === 'todos') return null
  const dias = DIAS_PERIODO[periodo]
  return new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - (dias - 1))
}

/** Interface mínima do builder do supabase-js usada pelos filtros (facilita teste). */
export interface ConsultaLeads<Q> {
  eq(coluna: string, valor: string): Q
  gte(coluna: string, valor: string): Q
  in(coluna: string, valores: number[]): Q
  or(filtros: string): Q
  order(coluna: string, opcoes?: { ascending?: boolean; nullsFirst?: boolean }): Q
}

export function aplicarFiltrosLeads<Q extends ConsultaLeads<Q>>(
  consulta: Q,
  filtros: FiltrosLeads,
  agora: Date,
  documentoLeadId?: string | null,
): Q {
  let q = consulta
  if (filtros.etapaId) q = q.eq('etapa_id', filtros.etapaId)
  else if (filtros.funilId) q = q.eq('funil_id', filtros.funilId)

  if (filtros.tagId) q = q.eq('filtro.tag_id', filtros.tagId)

  const inicio = inicioDoPeriodo(filtros.periodo, agora)
  if (inicio) q = q.gte('criado_em', inicio.toISOString())

  if (filtros.aniversario !== 'todos') q = q.in('aniversario_md', codigosDoPeriodo(filtros.aniversario, agora))

  const partes = partesBuscaLead(filtros.busca, documentoLeadId)
  if (partes.length) q = q.or(partes.join(','))

  if (filtros.ordem === 'cadastro') q = q.order('criado_em', { ascending: false })
  else q = q.order('ultima_mensagem_em', { ascending: false, nullsFirst: false })
  return q.order('id')
}

/** Select dos leads; o embed `filtro` só existe quando há filtro por tag. */
export function selectLeads(comFiltroTag: boolean): string {
  return `id, nome, telefone, funil_id, etapa_id, ultima_mensagem_em, criado_em, foto_path, aniversario_dia, aniversario_mes, lead_tags(tag_id), conversas(id, conexao_id, responsavel_id, ultima_mensagem_em)${
    comFiltroTag ? ', filtro:lead_tags!inner(tag_id)' : ''
  }`
}

export function filtrosAtivos(f: FiltrosLeads): boolean {
  return Boolean(
    f.busca.trim() || f.funilId || f.etapaId || f.tagId || f.periodo !== 'todos' || f.aniversario !== 'todos',
  )
}

/** Índices (0-based, inclusivos) da página `pagina` (1-based), para `.range()`. Com `total`, `ate` não passa do fim. */
export function intervaloPagina(pagina: number, total?: number | null): { de: number; ate: number } {
  const p = Math.max(1, Math.floor(pagina) || 1)
  const de = (p - 1) * TAMANHO_PAGINA
  let ate = de + TAMANHO_PAGINA - 1
  if (total != null) ate = Math.min(ate, total - 1)
  return { de, ate }
}

export function totalPaginas(total: number): number {
  return Math.max(1, Math.ceil(total / TAMANHO_PAGINA))
}

const numero = new Intl.NumberFormat('pt-BR')
export const formatarNumero = (n: number) => numero.format(n)

/** "51–100 de 1.284". */
export function rotuloIntervalo(pagina: number, total: number): string {
  if (total <= 0) return '0 de 0'
  const { de, ate } = intervaloPagina(pagina, total)
  return `${formatarNumero(de + 1)}–${formatarNumero(ate + 1)} de ${formatarNumero(total)}`
}

/** "1.284 leads" (admin) ou "1.284 leads visíveis para você" (atendente). */
export function rotuloContagem(total: number, admin: boolean): string {
  const base = `${formatarNumero(total)} ${total === 1 ? 'lead' : 'leads'}`
  if (admin) return base
  return `${base} ${total === 1 ? 'visível' : 'visíveis'} para você`
}

type ConversaResumo = { id: string; ultima_mensagem_em: string | null }

/** Conversa visível mais recente (destino do clique e fonte de responsável/conexão). */
export function conversaMaisRecente<C extends ConversaResumo>(conversas: C[]): C | null {
  let melhor: C | null = null
  for (const c of conversas) {
    if (!melhor || (c.ultima_mensagem_em ?? '') > (melhor.ultima_mensagem_em ?? '')) melhor = c
  }
  return melhor
}

const dois = (n: number) => String(n).padStart(2, '0')

/** "08/12/2026". */
export function dataCadastro(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()}`
}

/* ---------- URL ---------- */

const PERIODOS = Object.keys(ROTULO_PERIODO) as Periodo[]
const ANIVERSARIOS = Object.keys(ROTULO_ANIVERSARIO) as FiltroAniversario[]

export function filtrosDaUrl(p: URLSearchParams): { filtros: FiltrosLeads; pagina: number } {
  const periodo = p.get('periodo') as Periodo | null
  const aniversario = p.get('aniv') as FiltroAniversario | null
  const pagina = Number(p.get('pagina'))
  return {
    filtros: {
      busca: p.get('q') ?? '',
      funilId: p.get('funil'),
      etapaId: p.get('etapa'),
      tagId: p.get('tag'),
      periodo: periodo && PERIODOS.includes(periodo) ? periodo : 'todos',
      aniversario: aniversario && ANIVERSARIOS.includes(aniversario) ? aniversario : 'todos',
      ordem: p.get('ordem') === 'cadastro' ? 'cadastro' : 'ultima_mensagem',
    },
    pagina: Number.isInteger(pagina) && pagina > 1 ? pagina : 1,
  }
}

export function urlDosFiltros(f: FiltrosLeads, pagina: number): URLSearchParams {
  const p = new URLSearchParams()
  // CPF/CNPJ nunca vai para a URL (histórico do navegador, logs, link copiado).
  if (f.busca && !documentoDaBusca(f.busca)) p.set('q', f.busca)
  if (f.funilId) p.set('funil', f.funilId)
  if (f.etapaId) p.set('etapa', f.etapaId)
  if (f.tagId) p.set('tag', f.tagId)
  if (f.periodo !== 'todos') p.set('periodo', f.periodo)
  if (f.aniversario !== 'todos') p.set('aniv', f.aniversario)
  if (f.ordem !== 'ultima_mensagem') p.set('ordem', f.ordem)
  if (pagina > 1) p.set('pagina', String(pagina))
  return p
}
