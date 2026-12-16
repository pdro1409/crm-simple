import { EMBED_PREVIA } from '@/lib/previas'
import { ABA_PADRAO, type AbaAtendimento, type Escopo } from './abas-atendimento'

/** Status da conversa: seleção única. "Aguardando" e "Respondidas" olham a direção da última mensagem. */
export type StatusConversa = 'nao_lidas' | 'aguardando' | 'respondidas'

/** Período da última mensagem. "Personalizado" usa `de`/`ate` (`AAAA-MM-DD`, dia local). */
export type PeriodoConversa = 'hoje' | '7d' | '30d' | 'personalizado'

/** Valor da opção "Sem responsável" no filtro de atendente (os outros são `usuario_id`). */
export const SEM_RESPONSAVEL = 'sem'

export type FiltrosInbox = {
  /** Aba de atendimento (Em atendimento, Na fila…). */
  aba: AbaAtendimento
  /** "Minhas" ou "Todas" (o ▾ do título). */
  escopo: Escopo
  busca: string
  /** `usuario_id` dos atendentes e/ou `SEM_RESPONSAVEL`. */
  atendentes: string[]
  etapas: string[]
  status: StatusConversa | null
  periodo: PeriodoConversa | null
  de: string | null
  ate: string | null
  conexoes: string[]
  tags: string[]
}

export const FILTROS_INICIAIS: FiltrosInbox = {
  aba: ABA_PADRAO,
  escopo: 'todas',
  busca: '',
  atendentes: [],
  etapas: [],
  status: null,
  periodo: null,
  de: null,
  ate: null,
  conexoes: [],
  tags: [],
}

export const ROTULO_STATUS: Record<StatusConversa, string> = {
  nao_lidas: 'Não lidas',
  aguardando: 'Aguardando resposta',
  respondidas: 'Respondidas',
}

export const ROTULO_PERIODO: Record<PeriodoConversa, string> = {
  hoje: 'Hoje',
  '7d': '7 dias',
  '30d': '30 dias',
  personalizado: 'Personalizado',
}

/** Grupos do painel "Filtros" (cada um é um chip e conta 1 no botão). */
export type GrupoFiltro = 'atendentes' | 'etapas' | 'status' | 'periodo' | 'conexoes' | 'tags'

/** O filtro sem o grupo (remover o chip). */
export function semGrupo(f: FiltrosInbox, grupo: GrupoFiltro): FiltrosInbox {
  switch (grupo) {
    case 'status':
      return { ...f, status: null }
    case 'periodo':
      return { ...f, periodo: null, de: null, ate: null }
    default:
      return { ...f, [grupo]: [] }
  }
}

/** Período só conta quando dá para calcular o início ou o fim (personalizado sem datas não filtra). */
function periodoAtivo(f: FiltrosInbox): boolean {
  if (!f.periodo) return false
  return f.periodo !== 'personalizado' || dataValida(f.de) || dataValida(f.ate)
}

export function gruposAtivos(f: FiltrosInbox): GrupoFiltro[] {
  const g: GrupoFiltro[] = []
  if (f.atendentes.length) g.push('atendentes')
  if (f.etapas.length) g.push('etapas')
  if (f.status) g.push('status')
  if (periodoAtivo(f)) g.push('periodo')
  if (f.conexoes.length) g.push('conexoes')
  if (f.tags.length) g.push('tags')
  return g
}

/** Número do botão "Filtros": grupos do painel em uso (busca e aba ficam à mostra, fora da conta). */
export function contarFiltros(f: FiltrosInbox): number {
  return gruposAtivos(f).length
}

/** "Limpar": tira os filtros do painel e a busca; a aba e o escopo ficam. */
export function limparFiltros(f: FiltrosInbox): FiltrosInbox {
  return { ...FILTROS_INICIAIS, aba: f.aba, escopo: f.escopo }
}

/** Nomes para os chips (id → nome). Id sem nome (ainda carregando, ou apagado) entra só na contagem. */
export type NomesFiltros = {
  membros: ReadonlyMap<string, string>
  etapas: ReadonlyMap<string, string>
  conexoes: ReadonlyMap<string, string>
  tags: ReadonlyMap<string, string>
}

export type ChipFiltroInbox = { grupo: GrupoFiltro; rotulo: string; titulo: string }

/** `AAAA-MM-DD` → `dd/MM`. */
function diaMes(v: string): string {
  const [, m, d] = v.split('-')
  return `${d}/${m}`
}

function chipLista(
  grupo: GrupoFiltro,
  valores: string[],
  nomes: ReadonlyMap<string, string>,
  singular: string,
  plural: string,
): ChipFiltroInbox {
  const lista = valores.map((v) => nomes.get(v)).filter((n): n is string => Boolean(n))
  const titulo = lista.length ? `${valores.length === 1 ? singular : plural}: ${lista.join(', ')}` : plural
  if (valores.length === 1 && lista.length === 1) return { grupo, rotulo: `${singular}: ${lista[0]}`, titulo }
  return { grupo, rotulo: `${plural}: ${valores.length}`, titulo }
}

/** Um chip por grupo: com um valor, "Grupo: nome"; com vários, "Grupos: N" (cabe em 360 px). */
export function chipsDosFiltros(f: FiltrosInbox, nomes: NomesFiltros): ChipFiltroInbox[] {
  return gruposAtivos(f).map((grupo): ChipFiltroInbox => {
    switch (grupo) {
      case 'atendentes': {
        const comSem = new Map(nomes.membros)
        comSem.set(SEM_RESPONSAVEL, 'Sem responsável')
        if (f.atendentes.length === 1 && f.atendentes[0] === SEM_RESPONSAVEL)
          return { grupo, rotulo: 'Sem responsável', titulo: 'Atendente: Sem responsável' }
        return chipLista(grupo, f.atendentes, comSem, 'Atendente', 'Atendentes')
      }
      case 'etapas':
        return chipLista(grupo, f.etapas, nomes.etapas, 'Etapa', 'Etapas')
      case 'conexoes':
        return chipLista(grupo, f.conexoes, nomes.conexoes, 'Conexão', 'Conexões')
      case 'tags':
        return chipLista(grupo, f.tags, nomes.tags, 'Tag', 'Tags')
      case 'status': {
        const r = ROTULO_STATUS[f.status!]
        return { grupo, rotulo: r, titulo: `Status: ${r}` }
      }
      case 'periodo': {
        let r: string
        if (f.periodo === 'hoje') r = 'Hoje'
        else if (f.periodo === '7d') r = 'Últimos 7 dias'
        else if (f.periodo === '30d') r = 'Últimos 30 dias'
        else if (dataValida(f.de) && dataValida(f.ate)) r = f.de === f.ate ? diaMes(f.de) : `${diaMes(f.de)} a ${diaMes(f.ate)}`
        else if (dataValida(f.de)) r = `Desde ${diaMes(f.de)}`
        else r = `Até ${diaMes(f.ate!)}`
        return { grupo, rotulo: r, titulo: `Última mensagem: ${r}` }
      }
    }
  })
}

/** `AAAA-MM-DD` de um dia válido. */
export function dataValida(v: string | null | undefined): v is string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const [a, m, d] = v.split('-').map(Number)
  const dt = new Date(a, m - 1, d)
  return dt.getFullYear() === a && dt.getMonth() === m - 1 && dt.getDate() === d
}

function meiaNoiteLocal(v: string, somarDias = 0): Date {
  const [a, m, d] = v.split('-').map(Number)
  return new Date(a, m - 1, d + somarDias)
}

/**
 * Intervalo da última mensagem, em ISO: `desde` (inclusive) e `ate` (exclusivo). Hoje = desde 00:00 do dia local;
 * 7 e 30 dias contam o dia de hoje. Personalizado: de 00:00 do `de` até 00:00 do dia seguinte ao `ate`.
 */
export function intervaloPeriodo(f: FiltrosInbox, agora: Date): { desde: string | null; ate: string | null } {
  const inicioDoDia = (diasAtras: number) =>
    new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - diasAtras).toISOString()
  switch (f.periodo) {
    case 'hoje':
      return { desde: inicioDoDia(0), ate: null }
    case '7d':
      return { desde: inicioDoDia(6), ate: null }
    case '30d':
      return { desde: inicioDoDia(29), ate: null }
    case 'personalizado':
      return {
        desde: dataValida(f.de) ? meiaNoiteLocal(f.de).toISOString() : null,
        ate: dataValida(f.ate) ? meiaNoiteLocal(f.ate, 1).toISOString() : null,
      }
    default:
      return { desde: null, ate: null }
  }
}

/** Tira caracteres que quebram o filtro `or` do PostgREST. */
export function sanitizarBusca(texto: string): string {
  return texto
    .replace(/[,()*%\\:"'.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}

/**
 * Termo para buscar no e-mail: só quando o texto não tem espaço e tem letra ou "@". O ponto vira "_"
 * (curinga de um caractere do ilike), porque o filtro `or` do PostgREST não aceita ponto no valor.
 */
export function termoEmail(texto: string): string {
  const t = texto.trim().slice(0, 60)
  if (!t || /\s/.test(t) || !/[\p{L}@]/u.test(t)) return ''
  const limpo = t.replace(/[,()*%\\:"']/g, '').replace(/\./g, '_').toLowerCase()
  return limpo.replace(/[^\p{L}\p{N}]/gu, '').length >= 2 ? limpo : ''
}

/** Dígito verificador de CPF/CNPJ: soma ponderada módulo 11. */
function digitoVerificador(digitos: string, pesos: number[]): number {
  const soma = pesos.reduce((acc, peso, i) => acc + Number(digitos[i]) * peso, 0)
  const resto = soma % 11
  return resto < 2 ? 0 : 11 - resto
}

function documentoValido(d: string): boolean {
  if (/^(\d)\1+$/.test(d)) return false
  if (d.length === 11) {
    const p1 = [10, 9, 8, 7, 6, 5, 4, 3, 2]
    const p2 = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]
    return digitoVerificador(d, p1) === Number(d[9]) && digitoVerificador(d, p2) === Number(d[10])
  }
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const p2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  return digitoVerificador(d, p1) === Number(d[12]) && digitoVerificador(d, p2) === Number(d[13])
}

/**
 * Dígitos do texto de busca quando ele é um CPF (11) ou CNPJ (14) válido; senão, null. O dígito verificador
 * evita tratar como documento um celular digitado sem parênteses (11 dígitos também).
 */
export function documentoDaBusca(busca: string): string | null {
  const d = busca.replace(/\D/g, '')
  if (d.length !== 11 && d.length !== 14) return null
  // Só dígitos e separadores de máscara: "Maria 12345678909" não é busca por documento.
  if (!/^[\d\s./-]+$/.test(busca.trim())) return null
  return documentoValido(d) ? d : null
}

/**
 * Partes do filtro `or` da busca de leads: nome, e-mail e telefone (com 2 dígitos ou mais).
 * Texto que é um CPF/CNPJ válido: o id do lead que a API achou e, também, `telefone.like` com os dígitos,
 * porque um celular de 11 dígitos pode bater com o dígito verificador de um CPF e precisa continuar sendo
 * achado. Isso não expõe o documento de um jeito novo: qualquer texto de 11 dígitos já ia como telefone.
 * Sem `nome.ilike` com os dígitos.
 */
export function partesBuscaLead(busca: string, documentoLeadId?: string | null): string[] {
  const documento = documentoDaBusca(busca)
  if (documento) {
    const partes = [`telefone.like.*${documento}*`]
    if (documentoLeadId && /^[0-9a-f-]{36}$/i.test(documentoLeadId)) partes.unshift(`id.eq.${documentoLeadId}`)
    return partes
  }
  const termo = sanitizarBusca(busca)
  const partes: string[] = []
  if (termo) partes.push(`nome.ilike.*${termo}*`)
  const email = termoEmail(busca)
  if (email) partes.push(`email.ilike.*${email}*`)
  const digitos = termo.replace(/\D/g, '')
  if (digitos.length >= 2) partes.push(`telefone.like.*${digitos}*`)
  return partes
}

/** Interface mínima do builder do supabase-js usada pelos filtros (facilita teste). */
export interface ConsultaFiltravel<Q> {
  eq(coluna: string, valor: string | boolean): Q
  is(coluna: string, valor: null): Q
  in(coluna: string, valores: readonly string[]): Q
  gt(coluna: string, valor: number | string): Q
  gte(coluna: string, valor: string): Q
  lt(coluna: string, valor: string): Q
  or(filtros: string, opcoes?: { referencedTable?: string }): Q
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Só ids no formato uuid entram na consulta (o `or` do PostgREST é texto). */
export function idValido(v: string): boolean {
  return UUID.test(v)
}

/** Filtros do painel e a busca. A aba e o escopo ficam com `aplicarAba` (`abas-atendimento`). */
export function aplicarFiltrosConversas<Q extends ConsultaFiltravel<Q>>(
  consulta: Q,
  filtros: FiltrosInbox,
  documentoLeadId?: string | null,
  agora: Date = new Date(),
): Q {
  let q = consulta

  const ids = filtros.atendentes.filter(idValido)
  const semResponsavel = filtros.atendentes.includes(SEM_RESPONSAVEL)
  if (ids.length && semResponsavel) q = q.or(`responsavel_id.in.(${ids.join(',')}),responsavel_id.is.null`)
  else if (ids.length) q = q.in('responsavel_id', ids)
  else if (semResponsavel) q = q.is('responsavel_id', null)

  if (filtros.etapas.length) q = q.in('lead.etapa_id', filtros.etapas)

  if (filtros.status === 'nao_lidas') q = q.gt('nao_lidas', 0)
  // Só mensagem de pessoa (CRM ou celular) é resposta; automação e fora do horário não contam (coluna do banco).
  else if (filtros.status === 'aguardando') q = q.eq('previas.aguardando_resposta', true)
  else if (filtros.status === 'respondidas') q = q.eq('previas.aguardando_resposta', false)

  const { desde, ate } = intervaloPeriodo(filtros, agora)
  if (desde) q = q.gte('ultima_mensagem_em', desde)
  if (ate) q = q.lt('ultima_mensagem_em', ate)

  if (filtros.conexoes.length) q = q.in('conexao_id', filtros.conexoes)
  if (filtros.tags.length) q = q.in('lead.filtro.tag_id', filtros.tags)

  const partes = partesBuscaLead(filtros.busca, documentoLeadId)
  if (partes.length) q = q.or(partes.join(','), { referencedTable: 'lead' })
  return q
}

function filtraResposta(f: Pick<FiltrosInbox, 'status'>): boolean {
  return f.status === 'aguardando' || f.status === 'respondidas'
}

/**
 * Select das conversas (com a prévia de `conversa_previas`). O embed `filtro` só existe com filtro por tag; a prévia
 * vira `!inner` só com filtro de resposta (sem prévia, a conversa não tem mensagem e não entra).
 */
export function selectConversas(filtros: Pick<FiltrosInbox, 'tags' | 'status'>): string {
  const comTag = filtros.tags.length > 0
  const lead = `id, nome, telefone, foto_path, etapa_id, responsavel_id, aniversario_dia, aniversario_mes, lead_tags(tag_id)${comTag ? ', filtro:lead_tags!inner(tag_id)' : ''}`
  const previa = filtraResposta(filtros) ? 'previas:conversa_previas!inner(previa, tipo, aguardando_resposta)' : EMBED_PREVIA
  return `id, lead_id, conexao_id, responsavel_id, nao_lidas, ultima_mensagem_em, situacao, espera_ate, aguardando_desde, ${previa}, lead:leads!inner(${lead})`
}

/** Algum filtro além do padrão (escopo, busca ou painel). A aba não conta: toda lista está numa aba. */
export function filtrosAtivos(f: FiltrosInbox): boolean {
  return Boolean(f.busca.trim() || f.escopo !== 'todas' || contarFiltros(f))
}
