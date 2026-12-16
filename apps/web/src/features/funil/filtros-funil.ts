import { EMBED_PREVIA } from '@/lib/previas'
import type { CorTag, EtapaTipo } from '@/lib/tipos'
import { idValido, partesBuscaLead, sanitizarBusca } from '../mensagens/filtros'

/** Valor de `responsavel` que pede só leads cuja conversa não tem responsável. */
export const SEM_RESPONSAVEL = 'nenhum'

/** Opções de "Sem interação há N dias". */
export const DIAS_SEM_INTERACAO = [3, 7, 15, 30] as const

/* ---------- Intervalo (data de criação do negócio, `negocios.criado_em`) ---------- */

export type PeriodoIntervalo = 'tudo' | 'hoje' | '7d' | '30d' | '90d' | 'ano'

/** Período pronto (`?intervalo=`) ou personalizado (`?de=AAAA-MM-DD&ate=AAAA-MM-DD`, dias inteiros, horário local). */
export type Intervalo = { tipo: PeriodoIntervalo } | { tipo: 'personalizado'; de: string; ate: string }

export const ROTULO_INTERVALO: Record<PeriodoIntervalo, string> = {
  tudo: 'Todo o período',
  hoje: 'Hoje',
  '7d': 'Últimos 7 dias',
  '30d': 'Últimos 30 dias',
  '90d': 'Últimos 90 dias',
  ano: 'Este ano',
}

export const PERIODOS_INTERVALO = Object.keys(ROTULO_INTERVALO) as PeriodoIntervalo[]

export const TODO_PERIODO: Intervalo = { tipo: 'tudo' }

const DATA_URL = /^(\d{4})-(\d{2})-(\d{2})$/

/** `AAAA-MM-DD` válido como data local; `null` se não for. */
export function dataDaUrl(v: string | null | undefined): Date | null {
  const m = v ? DATA_URL.exec(v) : null
  if (!m) return null
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const data = new Date(a, mes - 1, d)
  return data.getFullYear() === a && data.getMonth() === mes - 1 && data.getDate() === d ? data : null
}

const dois = (n: number) => String(n).padStart(2, '0')
/** Data local → `AAAA-MM-DD`. */
export const dataParaUrl = (d: Date) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`
/** `AAAA-MM-DD` → `dd/mm/aaaa`. */
const dataCurta = (v: string) => v.split('-').reverse().join('/')

export function intervaloDaUrl(p: URLSearchParams): Intervalo {
  const de = dataDaUrl(p.get('de'))
  const ate = dataDaUrl(p.get('ate'))
  if (de && ate) {
    const [ini, fim] = de <= ate ? [de, ate] : [ate, de]
    return { tipo: 'personalizado', de: dataParaUrl(ini), ate: dataParaUrl(fim) }
  }
  const v = p.get('intervalo') as PeriodoIntervalo | null
  return v && PERIODOS_INTERVALO.includes(v) ? { tipo: v } : TODO_PERIODO
}

function escreverIntervalo(p: URLSearchParams, i: Intervalo) {
  p.delete('intervalo')
  p.delete('de')
  p.delete('ate')
  if (i.tipo === 'personalizado') {
    p.set('de', i.de)
    p.set('ate', i.ate)
  } else if (i.tipo !== 'tudo') p.set('intervalo', i.tipo)
}

/** Limites do intervalo: `desde` inclusivo, `antes` exclusivo (início do dia seguinte). `null` = sem limite. */
export function limitesIntervalo(i: Intervalo, agora: Date): { desde: Date | null; antes: Date | null } {
  const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate())
  const menosDias = (n: number) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - n)
  switch (i.tipo) {
    case 'tudo':
      return { desde: null, antes: null }
    case 'hoje':
      return { desde: hoje, antes: null }
    case '7d':
      return { desde: menosDias(6), antes: null }
    case '30d':
      return { desde: menosDias(29), antes: null }
    case '90d':
      return { desde: menosDias(89), antes: null }
    case 'ano':
      return { desde: new Date(hoje.getFullYear(), 0, 1), antes: null }
    case 'personalizado': {
      const de = dataDaUrl(i.de)
      const ate = dataDaUrl(i.ate)
      return {
        desde: de,
        antes: ate ? new Date(ate.getFullYear(), ate.getMonth(), ate.getDate() + 1) : null,
      }
    }
  }
}

export function rotuloIntervalo(i: Intervalo): string {
  if (i.tipo !== 'personalizado') return ROTULO_INTERVALO[i.tipo]
  return i.de === i.ate ? dataCurta(i.de) : `${dataCurta(i.de)} a ${dataCurta(i.ate)}`
}

const chaveIntervalo = (i: Intervalo) => (i.tipo === 'personalizado' ? `${i.de}..${i.ate}` : i.tipo)

/* ---------- Ordenação (`?ordem=`), vale para quadro e tabela ---------- */

export type OrdemQuadro = 'contato_recente' | 'contato_antigo' | 'criacao_recente' | 'criacao_antiga' | 'nome'
/** Nome antigo: a ordem era por coluna; agora é uma só para o funil. */
export type OrdemColuna = OrdemQuadro

export const ORDEM_PADRAO: OrdemQuadro = 'contato_recente'

export const ROTULO_ORDEM: Record<OrdemQuadro, string> = {
  contato_recente: 'Contato mais recente',
  contato_antigo: 'Contato mais antigo',
  criacao_recente: 'Entrada mais recente',
  criacao_antiga: 'Entrada mais antiga',
  nome: 'Nome (A–Z)',
}

export const ORDENS = Object.keys(ROTULO_ORDEM) as OrdemQuadro[]

export function ordemDaUrl(p: URLSearchParams): OrdemQuadro {
  const v = p.get('ordem') as OrdemQuadro | null
  return v && ORDENS.includes(v) ? v : ORDEM_PADRAO
}

/** Escreve a ordem na URL (a padrão não aparece) e mantém as outras chaves. */
export function urlComOrdem(atual: URLSearchParams, ordem: OrdemQuadro): URLSearchParams {
  const p = new URLSearchParams(atual)
  if (ordem === ORDEM_PADRAO) p.delete('ordem')
  else p.set('ordem', ordem)
  return p
}

/** Coluna e direção de cada ordem. Contato sem data e lead sem nome ficam sempre no fim. */
export const COLUNA_ORDEM: Record<OrdemQuadro, { coluna: 'ultima_mensagem_em' | 'criado_em' | 'nome'; asc: boolean }> = {
  contato_recente: { coluna: 'ultima_mensagem_em', asc: false },
  contato_antigo: { coluna: 'ultima_mensagem_em', asc: true },
  criacao_recente: { coluna: 'criado_em', asc: false },
  criacao_antiga: { coluna: 'criado_em', asc: true },
  nome: { coluna: 'nome', asc: true },
}

export interface ConsultaOrdenavel<Q> {
  order(coluna: string, opcoes?: { ascending?: boolean; nullsFirst?: boolean }): Q
}

/**
 * Aplica a ordem nos negócios e o desempate por id (paginação estável). Contato e criação são do negócio
 * (`ultima_mensagem_em` é cópia da do lead); o nome é o do lead, pelo embed para-um `lead` (`order=lead(nome)`).
 */
export function aplicarOrdem<Q extends ConsultaOrdenavel<Q>>(consulta: Q, ordem: OrdemQuadro): Q {
  const { coluna, asc } = COLUNA_ORDEM[ordem]
  return consulta.order(coluna === 'nome' ? 'lead(nome)' : coluna, { ascending: asc, nullsFirst: false }).order('id')
}

type Ordenavel = { id: string; nome?: string | null; ultima_mensagem_em?: string | null; criado_em?: string | null }

/**
 * Comparador no cliente igual à ordem do banco (para pôr o card movido no lugar certo da coluna).
 * Nulos no fim nos dois sentidos; empate pelo id. Por nome, a collation do Postgres pode divergir de
 * `localeCompare` (acentos, maiúsculas, pontuação): o card pode cair um lugar fora até a recarga da coluna,
 * que traz a ordem do banco e corrige.
 */
export function compararLeads(ordem: OrdemQuadro): (a: Ordenavel, b: Ordenavel) => number {
  const { coluna, asc } = COLUNA_ORDEM[ordem]
  return (a, b) => {
    const va = a[coluna] ?? null
    const vb = b[coluna] ?? null
    if (va !== vb) {
      if (va === null) return 1
      if (vb === null) return -1
      const c =
        coluna === 'nome'
          ? va.localeCompare(vb, 'pt-BR', { sensitivity: 'base' })
          : new Date(va).getTime() - new Date(vb).getTime()
      if (c !== 0) return asc ? c : -c
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  }
}

/* ---------- Visão (`?visao=`) ---------- */

export type VisaoFunil = 'quadro' | 'tabela' | 'grafico'

export const VISOES: VisaoFunil[] = ['quadro', 'tabela', 'grafico']

export const ROTULO_VISAO: Record<VisaoFunil, string> = { quadro: 'Quadro', tabela: 'Tabela', grafico: 'Gráfico' }

export function visaoDaUrl(p: URLSearchParams): VisaoFunil {
  const v = p.get('visao') as VisaoFunil | null
  return v && VISOES.includes(v) ? v : 'quadro'
}

/** O quadro é o padrão e não aparece na URL. */
export function urlComVisao(atual: URLSearchParams, visao: VisaoFunil): URLSearchParams {
  const p = new URLSearchParams(atual)
  if (visao === 'quadro') p.delete('visao')
  else p.set('visao', visao)
  return p
}

/* ---------- Filtros ---------- */

/** Situação do negócio pelo tipo da etapa: aberto (normal), ganho ou perdido. `null` = todas as colunas. */
export type SituacaoFiltro = 'abertos' | 'ganhos' | 'perdidos'

export const ROTULO_SITUACAO: Record<SituacaoFiltro, string> = { abertos: 'Abertos', ganhos: 'Ganhos', perdidos: 'Perdidos' }

const TIPO_DA_SITUACAO: Record<SituacaoFiltro, EtapaTipo> = { abertos: 'normal', ganhos: 'ganho', perdidos: 'perdido' }

/** Colunas que o filtro de situação mostra (Todos = todas). */
export function etapasDaSituacao<E extends { tipo: EtapaTipo }>(etapas: E[], situacao: SituacaoFiltro | null): E[] {
  return situacao ? etapas.filter((e) => e.tipo === TIPO_DA_SITUACAO[situacao]) : etapas
}

/**
 * Filtros do quadro. Vêm da URL (`?q=&resp=&etapa=&tag=&conexao=&parado=&situacao=` e `?intervalo=` ou `?de=&ate=`).
 * Valem sobre o negócio e o lead dele.
 */
export type FiltrosQuadro = {
  busca: string
  /** `usuario_id` do responsável pela conversa, ou `SEM_RESPONSAVEL`. */
  responsavel: string | null
  /** Mostra só a coluna dessa etapa. */
  etapaId: string | null
  tagId: string | null
  /** Conexão (instância) da conversa. */
  conexaoId: string | null
  /** Última mensagem há mais de N dias. */
  semInteracaoDias: number | null
  /** Só esconde colunas (como a etapa). */
  situacao: SituacaoFiltro | null
  /** Data de criação do negócio (`negocios.criado_em`). */
  intervalo: Intervalo
}

export type ChaveFiltro = Exclude<keyof FiltrosQuadro, 'busca' | 'intervalo'>

export const SEM_FILTROS: FiltrosQuadro = {
  busca: '',
  responsavel: null,
  etapaId: null,
  tagId: null,
  conexaoId: null,
  semInteracaoDias: null,
  situacao: null,
  intervalo: TODO_PERIODO,
}

const CHAVE_URL: Record<Exclude<keyof FiltrosQuadro, 'intervalo'>, string> = {
  busca: 'q',
  responsavel: 'resp',
  etapaId: 'etapa',
  tagId: 'tag',
  conexaoId: 'conexao',
  semInteracaoDias: 'parado',
  situacao: 'situacao',
}

const ID_VALIDO = /^[\w-]{1,64}$/

function idDaUrl(p: URLSearchParams, chave: string): string | null {
  const v = p.get(chave)
  return v && ID_VALIDO.test(v) ? v : null
}

export function filtrosDaUrl(p: URLSearchParams): FiltrosQuadro {
  const dias = Number(p.get(CHAVE_URL.semInteracaoDias))
  const situacao = p.get(CHAVE_URL.situacao)
  return {
    busca: (p.get(CHAVE_URL.busca) ?? '').slice(0, 60),
    responsavel: idDaUrl(p, CHAVE_URL.responsavel),
    etapaId: idDaUrl(p, CHAVE_URL.etapaId),
    tagId: idDaUrl(p, CHAVE_URL.tagId),
    conexaoId: idDaUrl(p, CHAVE_URL.conexaoId),
    semInteracaoDias: Number.isInteger(dias) && dias > 0 && dias <= 365 ? dias : null,
    // `in` aceitaria chaves herdadas (`toString`, `constructor`).
    situacao: situacao && Object.hasOwn(ROTULO_SITUACAO, situacao) ? (situacao as SituacaoFiltro) : null,
    intervalo: intervaloDaUrl(p),
  }
}

/** Escreve os filtros na URL e mantém as outras chaves (ex.: `funil`). */
export function urlComFiltros(atual: URLSearchParams, f: FiltrosQuadro): URLSearchParams {
  const p = new URLSearchParams(atual)
  for (const [k, chave] of Object.entries(CHAVE_URL) as [keyof typeof CHAVE_URL, string][]) {
    const v = f[k]
    const texto = k === 'busca' ? sanitizarBusca(String(v ?? '')) : v === null ? '' : String(v)
    if (texto) p.set(chave, texto)
    else p.delete(chave)
  }
  escreverIntervalo(p, f.intervalo)
  return p
}

/** Quantos filtros do painel estão ativos (a busca e o intervalo ficam de fora: têm controle próprio). */
export function contarFiltros(f: FiltrosQuadro): number {
  return (['responsavel', 'etapaId', 'tagId', 'conexaoId', 'semInteracaoDias', 'situacao'] as const).filter(
    (k) => f[k] !== null,
  ).length
}

export function temFiltro(f: FiltrosQuadro): boolean {
  return contarFiltros(f) > 0 || Boolean(sanitizarBusca(f.busca)) || f.intervalo.tipo !== 'tudo'
}

/**
 * Chave estável dos filtros que mudam a consulta (etapa e situação só escondem colunas). O intervalo vai no fim
 * para não mudar a posição do `tagId` (ver `INDICE_TAG_NA_CHAVE` em hooks-quadro).
 */
export function chaveFiltros(f: FiltrosQuadro): (string | number | null)[] {
  return [sanitizarBusca(f.busca), f.responsavel, f.tagId, f.conexaoId, f.semInteracaoDias, chaveIntervalo(f.intervalo)]
}

/* ---------- Chips ---------- */

export type FamiliaFiltro = 'pessoas' | 'andamento' | 'lead'

/** Cor de cada família de filtro (paleta das tags). */
export const COR_FAMILIA: Record<FamiliaFiltro, CorTag> = {
  pessoas: 'roxo',
  andamento: 'laranja',
  lead: 'azul',
}

const FAMILIA: Record<ChaveFiltro, FamiliaFiltro> = {
  responsavel: 'pessoas',
  etapaId: 'andamento',
  semInteracaoDias: 'andamento',
  situacao: 'andamento',
  tagId: 'lead',
  conexaoId: 'lead',
}

export type NomesFiltros = {
  membro: (id: string) => string | undefined
  etapa: (id: string) => string | undefined
  tag: (id: string) => string | undefined
  conexao: (id: string) => string | undefined
}

/** Chip de filtro ativo: `nome` (preto) e `valor` (azul), como "Responsável · Lara". */
export type ChipFiltro = { chave: ChaveFiltro; familia: FamiliaFiltro; nome: string; valor: string; rotulo: string }

export function chipsAtivos(f: FiltrosQuadro, nomes: NomesFiltros): ChipFiltro[] {
  const chips: ChipFiltro[] = []
  const add = (chave: ChaveFiltro, nome: string, valor: string) =>
    chips.push({ chave, familia: FAMILIA[chave], nome, valor, rotulo: `${nome} · ${valor}` })
  if (f.responsavel)
    add(
      'responsavel',
      'Responsável',
      f.responsavel === SEM_RESPONSAVEL ? 'Sem responsável' : (nomes.membro(f.responsavel) ?? 'Removido'),
    )
  if (f.situacao) add('situacao', 'Situação', ROTULO_SITUACAO[f.situacao])
  if (f.etapaId) add('etapaId', 'Etapa', nomes.etapa(f.etapaId) ?? 'Removida')
  if (f.semInteracaoDias) add('semInteracaoDias', 'Sem interação', `${f.semInteracaoDias}+ dias`)
  if (f.tagId) add('tagId', 'Tag', nomes.tag(f.tagId) ?? 'Removida')
  if (f.conexaoId) add('conexaoId', 'Conexão', nomes.conexao(f.conexaoId) ?? 'Removida')
  return chips
}

/* ---------- Consulta ---------- */

/** Filtro `or` do PostgREST para buscar leads por nome, e-mail, telefone ou documento; `null` sem termo. */
export function filtroBuscaLeads(busca: string, documentoLeadId?: string | null): string | null {
  const partes = partesBuscaLead(busca, documentoLeadId)
  return partes.length ? partes.join(',') : null
}

const camposLead = (comPrevia: boolean) =>
  `id, nome, telefone, ultima_mensagem_em, foto_path, responsavel_id, documento_mascarado, lead_tags(tag_id), conversas(id, conexao_id, ${comPrevia ? `${EMBED_PREVIA}, ` : ''}ultima_mensagem_em, responsavel_id, situacao, nao_lidas, conexoes(nome))`

/** Embeds `!inner` dos filtros por tag e por conversa, dentro do lead do negócio. */
function filtrosDoLead(f: FiltrosQuadro): string {
  let s = ''
  if (f.tagId) s += ', filtro_tag:lead_tags!inner(tag_id)'
  if (f.responsavel || f.conexaoId) s += ', filtro_conversa:conversas!inner(responsavel_id, conexao_id)'
  return s
}

/** Campos do negócio no card. */
export const CAMPOS_NEGOCIO_CARD =
  'id, numero, lead_id, funil_id, etapa_id, titulo, valor, valor_manual, ultima_mensagem_em, criado_em'

/**
 * Embeds do card: itens com o produto (link sob o nome), a próxima atividade pendente (filtro, ordem e limite em
 * `aplicarEmbedsCard`) e o funil dos campos preenchidos (o card conta só os do funil atual).
 */
export const EMBEDS_CARD =
  'itens:negocio_itens(id, quantidade, preco, criado_em, produto:produtos(id, nome)), proxima:negocio_atividades(id, titulo, vence_em), campos:negocio_campo_valores(campo:funil_campos(funil_id))'

export interface ConsultaEmbedsCard<Q> {
  is(coluna: string, valor: null): Q
  order(coluna: string, opcoes: { ascending?: boolean; referencedTable: string }): Q
  limit(n: number, opcoes: { referencedTable: string }): Q
}

/** Itens por ordem de inclusão; da atividade, só a pendente que vence primeiro. */
export function aplicarEmbedsCard<Q extends ConsultaEmbedsCard<Q>>(consulta: Q): Q {
  return consulta
    .order('criado_em', { ascending: true, referencedTable: 'itens' })
    .is('proxima.feita_em', null)
    .order('vence_em', { ascending: true, referencedTable: 'proxima' })
    .limit(1, { referencedTable: 'proxima' })
}

/**
 * `select` dos cards (negócios). O lead vem em `lead` (`!inner`, para os filtros sobre ele cortarem o negócio).
 * Filtros por tag e por conversa usam embed `!inner` com alias próprio dentro do lead.
 * A prévia (`conversa_previas`) só entra com `mensagens.ver`: sem ela, a tabela nem é consultada.
 */
export function selectCards(f: FiltrosQuadro, comPrevia = true): string {
  return `${CAMPOS_NEGOCIO_CARD}, ${EMBEDS_CARD}, lead:leads!inner(${camposLead(comPrevia)}${filtrosDoLead(f)})`
}

/** `select` da soma da coluna: só o valor, com os mesmos filtros. */
export function selectSoma(f: FiltrosQuadro): string {
  return `valor, lead:leads!inner(id${filtrosDoLead(f)})`
}

/** `select` da contagem `head` por etapa (visão Gráfico): só o lead com os embeds de filtro. */
export function selectContagem(f: FiltrosQuadro): string {
  return `id, lead:leads!inner(id${filtrosDoLead(f)})`
}

/** `select` da visão Tabela: os campos do card (sem prévia) mais a data de fechamento. */
export function selectTabela(f: FiltrosQuadro): string {
  return `${CAMPOS_NEGOCIO_CARD}, fechado_em, lead:leads!inner(${camposLead(false)}${filtrosDoLead(f)})`
}

/** Interface mínima do builder do supabase-js usada pelos filtros (facilita teste). */
export interface ConsultaQuadro<Q> {
  eq(coluna: string, valor: string): Q
  is(coluna: string, valor: null): Q
  gte(coluna: string, valor: string): Q
  lt(coluna: string, valor: string): Q
  or(filtro: string, opcoes?: { referencedTable?: string }): Q
}

/** Número do negócio na busca: "#123" (só o número) ou "123" (número, nome ou telefone). */
export function numeroDaBusca(busca: string): { numero: number; exato: boolean } | null {
  const t = busca.trim()
  const comCerquilha = /^#\s*(\d{1,9})$/.exec(t)
  if (comCerquilha) return { numero: Number(comCerquilha[1]), exato: true }
  if (/^\d{1,9}$/.test(t)) return { numero: Number(t), exato: false }
  return null
}

/** Negócio achado pelo número digitado na busca (consulta prévia, como o documento). */
/** `leadCasa`: o lead do negócio casa sozinho com a busca (nome/telefone); aí todos os negócios dele entram. */
export type NegocioDoNumero = { id: string; lead_id: string; leadCasa?: boolean }

export function aplicarFiltrosQuadro<Q extends ConsultaQuadro<Q>>(
  consulta: Q,
  f: FiltrosQuadro,
  agora: Date,
  documentoLeadId?: string | null,
  doNumero?: NegocioDoNumero | null,
): Q {
  let q = consulta
  if (f.tagId) q = q.eq('lead.filtro_tag.tag_id', f.tagId)
  if (f.responsavel === SEM_RESPONSAVEL) q = q.is('lead.filtro_conversa.responsavel_id', null)
  else if (f.responsavel) q = q.eq('lead.filtro_conversa.responsavel_id', f.responsavel)
  if (f.conexaoId) q = q.eq('lead.filtro_conversa.conexao_id', f.conexaoId)
  if (f.semInteracaoDias) {
    // `negocios.ultima_mensagem_em` é cópia da do lead.
    const limite = new Date(agora.getTime() - f.semInteracaoDias * 86_400_000)
    q = q.lt('ultima_mensagem_em', limite.toISOString())
  }
  const { desde, antes } = limitesIntervalo(f.intervalo, agora)
  if (desde) q = q.gte('criado_em', desde.toISOString())
  if (antes) q = q.lt('criado_em', antes.toISOString())
  const numero = numeroDaBusca(f.busca)
  if (numero?.exato) return q.eq('numero', String(numero.numero))
  const partes = partesBuscaLead(f.busca, documentoLeadId)
  if (partes.length && doNumero && idValido(doNumero.id) && idValido(doNumero.lead_id)) {
    // "123": o negócio #123 ou negócios cujo lead casa com a busca. O PostgREST não junta num só `or` a coluna do
    // negócio e a do lead: o lead do #123 entra na busca do lead e, desse lead, só o #123 passa.
    if (!doNumero.leadCasa) q = q.or(`id.eq.${doNumero.id},lead_id.neq.${doNumero.lead_id}`)
    partes.unshift(`id.eq.${doNumero.lead_id}`)
  }
  if (partes.length) q = q.or(partes.join(','), { referencedTable: 'lead' })
  return q
}
