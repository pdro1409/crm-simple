import { useEffect, useRef } from 'react'
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query'
import { toast } from 'sonner'
import { aplicarAlcanceNegocios } from '@/lib/alcance'
import { api } from '@/lib/api'
import { previaDoEmbed } from '@/lib/previas'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Etapa, Lead, Negocio } from '@/lib/tipos'
import { somarValores } from '../negocios/formato'
import type { SituacaoConversa } from '../atendimento/situacao'
import { useAlcanceLeads } from '../auth/sessao'
import { leadIdPorDocumento } from '../ficha/hooks'
import { partesBuscaLead } from '../mensagens/filtros'
import {
  aplicarEmbedsCard,
  aplicarFiltrosQuadro,
  aplicarOrdem,
  chaveFiltros,
  compararLeads,
  etapasDaSituacao,
  numeroDaBusca,
  ORDEM_PADRAO,
  selectCards,
  selectContagem,
  selectSoma,
  selectTabela,
  SEM_FILTROS,
  temFiltro,
  type FiltrosQuadro,
  type NegocioDoNumero,
  type OrdemQuadro,
} from './filtros-funil'

export { filtroBuscaLeads, SEM_FILTROS, temFiltro, type FiltrosQuadro, type OrdemColuna } from './filtros-funil'

export const TAMANHO_COLUNA = 50

export type ConversaCard = {
  id: string
  conexao_id: string | null
  /** Prévia da última mensagem (`conversa_previas`); `null` sem `mensagens.ver` ou antes da 1ª mensagem. */
  previa: string | null
  ultima_mensagem_em: string | null
  responsavel_id: string | null
  /** Situação: o "Atendente ▸" e o "Sem atendente" só agem em conversa aberta ou em espera. Opcional nos testes. */
  situacao?: SituacaoConversa
  /** Mensagens não lidas da conversa (ponto vermelho no card). Opcional nos testes; a consulta sempre traz. */
  nao_lidas?: number
  conexoes?: { nome: string } | null
}

/** Lead do negócio, como o card mostra. */
export type LeadDoCard = Pick<Lead, 'id' | 'nome' | 'telefone' | 'ultima_mensagem_em'> & {
  /** Caminho da foto no bucket `fotos-leads`. */
  foto_path?: string | null
  /** Atendente principal do lead (`leads.responsavel_id`); opcional em selects antigos. */
  responsavel_id?: string | null
  /** CPF ou CNPJ mascarado: com "/" é CNPJ (selo Empresa). Opcional nos testes; a consulta sempre traz. */
  documento_mascarado?: string | null
  lead_tags: { tag_id: string }[]
  conversas: ConversaCard[]
}

/** Item do negócio no card (o link sob o nome mostra o primeiro). */
export type ItemCard = {
  id: string
  quantidade: number
  preco: number
  criado_em: string
  produto: { id: string; nome: string } | null
}

/** Próxima atividade pendente (menor `vence_em` sem `feita_em`). */
export type AtividadeCard = { id: string; titulo: string; vence_em: string }

/** Card do quadro: um negócio, com o lead embutido. */
export type CardNegocio = Pick<
  Negocio,
  'id' | 'lead_id' | 'funil_id' | 'etapa_id' | 'titulo' | 'valor' | 'ultima_mensagem_em'
> & {
  /** Criação do negócio (ordenação e intervalo). Opcional nos testes; a consulta sempre traz. */
  criado_em?: string
  /** Número do negócio na conta (#12). Os campos opcionais abaixo vêm sempre na consulta do quadro. */
  numero?: number
  /** `true`: o valor foi digitado e a soma dos itens não o sobrescreve. */
  valor_manual?: boolean
  /** Itens por ordem de inclusão. */
  itens?: ItemCard[]
  proxima_atividade?: AtividadeCard | null
  /** Valores preenchidos de campos adicionais do funil atual. */
  campos_preenchidos?: number
  lead: LeadDoCard
}

export type PaginaColuna = { itens: CardNegocio[]; total: number | null }
type Dados = InfiniteData<PaginaColuna, number>

/** Prefixo das colunas: o Realtime e o botão de atualizar invalidam por ele. */
export const PREFIXO_COLUNAS = 'funil-leads'
export const PREFIXO_CONTAGENS = 'funil-contagens'
export const PREFIXO_SOMAS = 'funil-somas'

/** A busca entra saneada na chave, para que "Ana" e " Ana " sejam a mesma consulta. */
export const chaveColuna = (
  etapaId: string,
  filtros: FiltrosQuadro,
  ordem: OrdemQuadro = ORDEM_PADRAO,
  comPrevia = true,
): QueryKey => [PREFIXO_COLUNAS, etapaId, ...chaveFiltros(filtros), ordem, comPrevia]

/** Posição da ordem na chave da coluna (o mover otimista põe o card no lugar certo de cada variante). */
const INDICE_ORDEM_NA_CHAVE = 2 + chaveFiltros(SEM_FILTROS).length

function ordemDaChave(chave: QueryKey): OrdemQuadro {
  const v = chave[INDICE_ORDEM_NA_CHAVE]
  return typeof v === 'string' && v in ORDEM_VALIDA ? (v as OrdemQuadro) : ORDEM_PADRAO
}
const ORDEM_VALIDA: Record<OrdemQuadro, true> = {
  contato_recente: true,
  contato_antigo: true,
  criacao_recente: true,
  criacao_antiga: true,
  nome: true,
}

export type EstadoQuadro = 'carregando' | 'com-negocios' | 'funil-vazio' | 'nada-encontrado'

/**
 * Situação do quadro inteiro a partir do total de cada coluna (`null` = ainda carregando ou com erro).
 * Só declara vazio quando todas as colunas responderam 0.
 */
export function estadoDoQuadro(totais: (number | null | undefined)[], filtros: FiltrosQuadro): EstadoQuadro {
  if (totais.some((t) => typeof t === 'number' && t > 0)) return 'com-negocios'
  if (totais.length === 0 || totais.some((t) => typeof t !== 'number')) return 'carregando'
  return temFiltro(filtros) ? 'nada-encontrado' : 'funil-vazio'
}

/** Conversa visível mais recente do lead (fonte da prévia, da conexão e destino do "Abrir conversa"). */
export function conversaMaisRecente<C extends Pick<ConversaCard, 'ultima_mensagem_em'>>(card: { conversas: C[] }): C | null {
  let melhor: C | null = null
  for (const c of card.conversas) {
    if (!melhor || (c.ultima_mensagem_em ?? '') > (melhor.ultima_mensagem_em ?? '')) melhor = c
  }
  return melhor
}

/** Linha crua do PostgREST (negócio com o lead embutido, embeds de filtro e prévia crua). */
type LinhaBruta<C extends CardNegocio> = Omit<C, 'lead'> & {
  /** Embed com `limit 1`: a próxima pendente ou nada. */
  proxima?: AtividadeCard[]
  campos?: { campo: { funil_id: string } | null }[]
  lead: Omit<LeadDoCard, 'conversas'> & {
    filtro_tag?: unknown
    filtro_conversa?: unknown
    conversas: (Omit<ConversaCard, 'previa'> & { previas?: Parameters<typeof previaDoEmbed>[0] })[]
  }
}

/** Tira os embeds de filtro, converte a prévia, a próxima atividade e a contagem dos campos do funil atual. */
export function linhaParaCard<C extends CardNegocio>({ lead, proxima, campos, ...n }: LinhaBruta<C>): C {
  const { filtro_tag: _t, filtro_conversa: _c, conversas, ...l } = lead
  const card = {
    ...n,
    lead: { ...l, conversas: conversas.map(({ previas, ...c }) => ({ ...c, previa: previaDoEmbed(previas) })) },
  } as C
  if (proxima) card.proxima_atividade = proxima[0] ?? null
  if (campos) card.campos_preenchidos = campos.filter((v) => v.campo?.funil_id === n.funil_id).length
  return card
}

/**
 * "123" na busca pode ser o número de um negócio: acha qual (RLS: só da conta e visível). Fica em cache por
 * 30 s por número. "#123" não precisa (filtra direto) e erro vira null (a busca por nome e telefone continua).
 */
export async function negocioPorNumero(qc: QueryClient, busca: string): Promise<NegocioDoNumero | null> {
  const n = numeroDaBusca(busca)
  if (!n || n.exato) return null
  try {
    return await qc.fetchQuery({
      queryKey: ['busca-numero', busca.trim()],
      staleTime: 30_000,
      queryFn: async (): Promise<NegocioDoNumero | null> => {
        const { data, error } = await supabase.from('negocios').select('id, lead_id').eq('numero', n.numero).maybeSingle()
        if (error) throw error
        if (!data) return null
        // O lead do #123 casa sozinho com a busca (ex.: "123" no telefone)? Então todos os negócios dele entram.
        const partes = partesBuscaLead(busca)
        let leadCasa = false
        if (partes.length) {
          const r = await supabase.from('leads').select('id').eq('id', data.lead_id).or(partes.join(',')).maybeSingle()
          if (r.error) throw r.error
          leadCasa = Boolean(r.data)
        }
        return { ...data, leadCasa }
      },
    })
  } catch {
    return null
  }
}

/** Consultas prévias da busca: lead pelo CPF/CNPJ e negócio pelo número. */
async function resolverBusca(qc: QueryClient, busca: string) {
  const [documentoLeadId, doNumero] = await Promise.all([leadIdPorDocumento(qc, busca), negocioPorNumero(qc, busca)])
  return { documentoLeadId, doNumero }
}

/**
 * Cards de uma etapa. O alcance do cargo (funis e "meus leads") entra na consulta e no fim da chave: as posições de
 * `chaveColuna` (tag, ordem) continuam valendo para o Realtime e o mover otimista.
 */
export function useColuna(etapaId: string, filtros: FiltrosQuadro, ordem: OrdemQuadro = ORDEM_PADRAO, comPrevia = true) {
  const qc = useQueryClient()
  const { alcance, usuarioId, chave } = useAlcanceLeads()
  return useInfiniteQuery({
    queryKey: [...chaveColuna(etapaId, filtros, ordem, comPrevia), chave],
    placeholderData: keepPreviousData,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<PaginaColuna> => {
      const base = aplicarEmbedsCard(
        aplicarAlcanceNegocios(
          supabase
            .from('negocios')
            .select(selectCards(filtros, comPrevia), { count: pageParam === 0 ? 'exact' : undefined })
            .eq('etapa_id', etapaId),
          alcance,
          usuarioId,
        ).abortSignal(signal),
      )
      const { documentoLeadId, doNumero } = await resolverBusca(qc, filtros.busca)
      const { data, error, count } = await aplicarOrdem(
        aplicarFiltrosQuadro(base, filtros, new Date(), documentoLeadId, doNumero),
        ordem,
      ).range(pageParam, pageParam + TAMANHO_COLUNA - 1)
      if (error) throw error
      return { itens: (data as unknown as LinhaBruta<CardNegocio>[]).map(linhaParaCard), total: count ?? null }
    },
    getNextPageParam: (ultima, todas) =>
      ultima.itens.length === TAMANHO_COLUNA ? todas.length * TAMANHO_COLUNA : undefined,
  })
}

export function totalDaColuna(d: InfiniteData<PaginaColuna, unknown> | undefined): number | null {
  return d?.pages[0]?.total ?? null
}

/** Linhas por página na soma da coluna (o `max_rows` do PostgREST é 1000). */
const PAGINA_SOMA = 1000

export const chaveSoma = (etapaId: string, filtros: FiltrosQuadro): QueryKey => [PREFIXO_SOMAS, etapaId, ...chaveFiltros(filtros)]

/**
 * Soma em R$ dos negócios da coluna, com os mesmos filtros. Sem agregação no PostgREST: lê só `valor`
 * (negócios com valor), em páginas de 1000, e soma em centavos.
 */
export function useSomaColuna(etapaId: string, filtros: FiltrosQuadro) {
  const qc = useQueryClient()
  const { alcance, usuarioId, chave } = useAlcanceLeads()
  return useQuery({
    queryKey: [...chaveSoma(etapaId, filtros), chave],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<number> => {
      const { documentoLeadId, doNumero } = await resolverBusca(qc, filtros.busca)
      const valores: number[] = []
      for (let de = 0; ; de += PAGINA_SOMA) {
        const base = aplicarAlcanceNegocios(
          supabase.from('negocios').select(selectSoma(filtros)).eq('etapa_id', etapaId).not('valor', 'is', null),
          alcance,
          usuarioId,
        ).abortSignal(signal)
        const { data, error } = await aplicarFiltrosQuadro(base, filtros, new Date(), documentoLeadId, doNumero)
          .order('id')
          .range(de, de + PAGINA_SOMA - 1)
        if (error) throw error
        const linhas = data as unknown as { valor: number | null }[]
        for (const l of linhas) if (l.valor !== null) valores.push(l.valor)
        if (linhas.length < PAGINA_SOMA) break
      }
      return somarValores(valores)
    },
  })
}

/**
 * Total de negócios por funil (sem filtros, com o alcance do cargo), para as abas e o cabeçalho. Uma contagem `head`
 * por funil. "Meus leads" precisa do embed do lead para filtrar pelo atendente principal.
 */
export function useContagensFunis(funilIds: string[]) {
  const { alcance, usuarioId, chave } = useAlcanceLeads()
  return useQuery({
    queryKey: [PREFIXO_CONTAGENS, funilIds, chave],
    enabled: funilIds.length > 0,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<Record<string, number>> => {
      const pares = await Promise.all(
        funilIds.map(async (id) => {
          const { count, error } = await aplicarAlcanceNegocios(
            supabase
              .from('negocios')
              .select(alcance.leads === 'meus' ? 'id, lead:leads!inner(id)' : 'id', { count: 'exact', head: true })
              .eq('funil_id', id),
            alcance,
            usuarioId,
          ).abortSignal(signal)
          if (error) throw error
          return [id, count ?? 0] as const
        }),
      )
      return Object.fromEntries(pares)
    },
  })
}

/**
 * Negócios de cada etapa com os filtros e o intervalo (visão Gráfico). Uma contagem `head` por etapa.
 * O prefixo é o das contagens: o Realtime e o botão de atualizar já invalidam por ele.
 */
export function useContagensEtapas(etapaIds: string[], filtros: FiltrosQuadro) {
  const qc = useQueryClient()
  const { alcance, usuarioId, chave } = useAlcanceLeads()
  return useQuery({
    queryKey: [PREFIXO_CONTAGENS, 'etapas', etapaIds, ...chaveFiltros(filtros), chave],
    enabled: etapaIds.length > 0,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<Record<string, number>> => {
      const { documentoLeadId, doNumero } = await resolverBusca(qc, filtros.busca)
      const agora = new Date()
      const pares = await Promise.all(
        etapaIds.map(async (id) => {
          const base = aplicarAlcanceNegocios(
            supabase
              .from('negocios')
              .select(selectContagem(filtros), { count: 'exact', head: true })
              .eq('etapa_id', id),
            alcance,
            usuarioId,
          ).abortSignal(signal)
          const { count, error } = await aplicarFiltrosQuadro(base, filtros, agora, documentoLeadId, doNumero)
          if (error) throw error
          return [id, count ?? 0] as const
        }),
      )
      return Object.fromEntries(pares)
    },
  })
}

export const TAMANHO_TABELA = 50

/** Linha da visão Tabela: o negócio do card (sem prévia) e a data de fechamento. */
export type LinhaNegocioTabela = CardNegocio & { fechado_em: string | null }

export type PaginaTabela = { itens: LinhaNegocioTabela[]; total: number | null }

/**
 * Negócios do funil na visão Tabela, com busca, filtros, situação, intervalo e ordem do quadro; paginação infinita.
 * A chave usa o prefixo das colunas (com `tabela:<funil>` no lugar da etapa), para o Realtime do quadro,
 * a exclusão de negócio e o botão de atualizar valerem aqui também. As linhas têm a forma do card (`lead_id`,
 * `lead.conversas`): o Realtime do quadro as reconhece.
 */
export function useNegociosTabela(
  funilId: string,
  etapas: Pick<Etapa, 'id' | 'tipo'>[],
  filtros: FiltrosQuadro,
  ordem: OrdemQuadro,
) {
  const qc = useQueryClient()
  const { alcance, usuarioId, chave } = useAlcanceLeads()
  // Situação: só as etapas daquele tipo (como no Quadro e no Gráfico, mas na consulta).
  const etapasSituacao = filtros.situacao ? etapasDaSituacao(etapas, filtros.situacao).map((e) => e.id) : null
  return useInfiniteQuery({
    queryKey: [
      PREFIXO_COLUNAS,
      `tabela:${funilId}`,
      ...chaveFiltros(filtros),
      ordem,
      filtros.etapaId,
      filtros.situacao,
      etapasSituacao,
      chave,
    ],
    placeholderData: keepPreviousData,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<PaginaTabela> => {
      let base = aplicarAlcanceNegocios(
        supabase
          .from('negocios')
          .select(selectTabela(filtros), { count: pageParam === 0 ? 'exact' : undefined })
          .eq('funil_id', funilId),
        alcance,
        usuarioId,
      ).abortSignal(signal)
      if (filtros.etapaId) base = base.eq('etapa_id', filtros.etapaId)
      if (etapasSituacao) base = base.in('etapa_id', etapasSituacao)
      const { documentoLeadId, doNumero } = await resolverBusca(qc, filtros.busca)
      const { data, error, count } = await aplicarOrdem(
        aplicarFiltrosQuadro(base, filtros, new Date(), documentoLeadId, doNumero),
        ordem,
      ).range(pageParam, pageParam + TAMANHO_TABELA - 1)
      if (error) throw error
      return { itens: (data as unknown as LinhaBruta<LinhaNegocioTabela>[]).map(linhaParaCard), total: count ?? null }
    },
    getNextPageParam: (ultima, todas) =>
      ultima.itens.length === TAMANHO_TABELA ? todas.length * TAMANHO_TABELA : undefined,
  })
}

/** Chave das mutações de mover card: o Realtime espera elas terminarem antes de recarregar as colunas. */
export const CHAVE_MOVER: QueryKey = ['mover-card']

/** Posição do `tagId` na chave da coluna e da soma (ver `chaveColuna`, `chaveSoma` e `chaveFiltros`). */
const INDICE_TAG_NA_CHAVE = 4
/** Posição do `tagId` na chave das contagens por etapa (`useContagensEtapas`). */
const INDICE_TAG_NA_CONTAGEM = 5
/** Posições da busca e do "sem interação há N dias" na chave da soma (`chaveSoma`). */
const INDICE_BUSCA_NA_SOMA = 2
const INDICE_SEM_INTERACAO_NA_SOMA = 6

/** Filtro da soma que depende de um dado que muda sem mexer em valor nem etapa. */
type DependenciaSoma = 'busca' | 'semInteracao'
const INDICE_DEPENDENCIA: Record<DependenciaSoma, number> = {
  busca: INDICE_BUSCA_NA_SOMA,
  semInteracao: INDICE_SEM_INTERACAO_NA_SOMA,
}

type Pendente = {
  tudo: boolean
  colunas: boolean
  /** Somas e contagens, sem as colunas (negócio fora do cache apagado). */
  totais: boolean
  somasPor: Set<DependenciaSoma>
  tags: Set<string>
  /** Tags cujas contagens (Gráfico filtrado pela tag) recarregam. */
  contagensTags: Set<string>
}
const nadaPendente = (): Pendente => ({
  tudo: false,
  colunas: false,
  totais: false,
  somasPor: new Set(),
  tags: new Set(),
  contagensTags: new Set(),
})

const mesmoValor = (a: unknown, b: unknown) => (a == null || b == null ? a == null && b == null : Number(a) === Number(b))

/**
 * UPDATE de negócio muda a soma da coluna? Só se `valor` ou `etapa_id` mudou. O payload do Realtime não traz o
 * registro antigo (replica identity padrão): compara com as cópias do negócio no cache das colunas. Negócio fora
 * do cache conta como mudança (por segurança).
 */
export function updateMudaSoma(
  emCache: readonly Pick<CardNegocio, 'valor' | 'etapa_id'>[],
  novo: { valor?: unknown; etapa_id?: unknown },
): boolean {
  if (emCache.length === 0) return true
  return emCache.some((c) => c.etapa_id !== novo.etapa_id || !mesmoValor(c.valor, novo.valor))
}

/**
 * Realtime de `negocios`, `leads` e `lead_tags`: recarrega as colunas, as somas e as contagens (com folga).
 * As somas e as contagens só recarregam quando podem mudar: INSERT e DELETE de negócio, UPDATE que mexe em valor
 * ou etapa (ver `updateMudaSoma`) e mudança de tag. UPDATE que só traz a última mensagem recarrega as colunas e,
 * das somas, só as filtradas por "sem interação"; mudança no lead, só as somas com busca.
 * DELETE de negócio desconhecido só recarrega as somas e as contagens; mudança de lead fora do quadro é ignorada.
 * Tag nova num lead fora do cache só recarrega as colunas filtradas por ela; tag nova ou tirada, as contagens
 * filtradas por ela. Enquanto um card está sendo movido, a recarga espera:
 * refazer a consulta antes da API responder traria o card de volta para a coluna de origem.
 */
export function useQuadroTempoReal(comPrevia = false) {
  const qc = useQueryClient()
  // "Meus leads": um lead fora do cache pode passar a ser meu (atendente principal mudou, inclusive pela conversa).
  const soMeus = useAlcanceLeads().alcance.leads === 'meus'
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pendente = useRef<Pendente>(nadaPendente())
  useEffect(() => () => clearTimeout(timer.current), [])
  const recarregar = () => {
    if (qc.isMutating({ mutationKey: CHAVE_MOVER }) > 0) {
      agendar()
      return
    }
    const { tudo, colunas, totais, somasPor, tags, contagensTags } = pendente.current
    pendente.current = nadaPendente()
    if (tudo) {
      void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS] })
      void qc.invalidateQueries({ queryKey: [PREFIXO_SOMAS] })
      void qc.invalidateQueries({ queryKey: [PREFIXO_CONTAGENS] })
      return
    }
    if (totais) {
      void qc.invalidateQueries({ queryKey: [PREFIXO_SOMAS] })
      void qc.invalidateQueries({ queryKey: [PREFIXO_CONTAGENS] })
    }
    if (colunas) {
      void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS] })
      if (somasPor.size > 0) {
        const indices = [...somasPor].map((d) => INDICE_DEPENDENCIA[d])
        void qc.invalidateQueries({
          queryKey: [PREFIXO_SOMAS],
          predicate: (q) => indices.some((i) => Boolean(q.queryKey[i])),
        })
      }
    }
    if (tags.size > 0) {
      const daTag = (q: { queryKey: QueryKey }) => tags.has(q.queryKey[INDICE_TAG_NA_CHAVE] as string)
      void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS], predicate: daTag })
      void qc.invalidateQueries({ queryKey: [PREFIXO_SOMAS], predicate: daTag })
    }
    if (contagensTags.size > 0 && !totais) {
      void qc.invalidateQueries({
        queryKey: [PREFIXO_CONTAGENS],
        predicate: (q) => contagensTags.has(q.queryKey[INDICE_TAG_NA_CONTAGEM] as string),
      })
    }
  }
  function agendar() {
    clearTimeout(timer.current)
    timer.current = setTimeout(recarregar, 500)
  }
  const agendarTudo = () => {
    pendente.current.tudo = true
    agendar()
  }
  /** Recarrega as colunas e só as somas que dependem de `dependencia` (nenhuma, sem ela). */
  const agendarColunas = (dependencia?: DependenciaSoma) => {
    pendente.current.colunas = true
    if (dependencia) pendente.current.somasPor.add(dependencia)
    agendar()
  }
  const cards = () =>
    qc.getQueriesData<Dados>({ queryKey: [PREFIXO_COLUNAS] }).flatMap(([, d]) => d?.pages.flatMap((p) => p.itens) ?? [])
  const negocioConhecido = (id: unknown) => cards().some((n) => n.id === id)
  const leadConhecido = (id: unknown) => cards().some((n) => n.lead_id === id)
  const temVarianteDaTag = (tagId: string) =>
    qc.getQueryCache().findAll({ queryKey: [PREFIXO_COLUNAS] }).some((q) => q.queryKey[INDICE_TAG_NA_CHAVE] === tagId)

  useRealtime(
    'negocios',
    (p) => {
      if (p.eventType === 'DELETE' && !negocioConhecido((p.old as { id?: string }).id)) {
        // Fora das colunas carregadas, mas pesa nas somas (coluna não carregada toda) e nas contagens.
        pendente.current.totais = true
        agendar()
        return
      }
      if (p.eventType === 'UPDATE') {
        const novo = p.new as { id?: string; valor?: unknown; etapa_id?: unknown }
        const emCache = cards().filter((n) => n.id === novo.id)
        if (!updateMudaSoma(emCache, novo)) {
          // Ex.: só a última mensagem mudou. Ela pesa no filtro "sem interação há N dias".
          agendarColunas('semInteracao')
          return
        }
      }
      agendarTudo()
    },
    { aoReconectar: agendarTudo },
  )
  // Nome, foto ou telefone do lead de um card (a última mensagem chega pela cópia em `negocios`).
  useRealtime(
    'leads',
    (p) => {
      if (soMeus) agendarTudo()
      // Nome, e-mail ou telefone pesam só na busca.
      else if (leadConhecido((p.new as { id?: string }).id)) agendarColunas('busca')
    },
    { eventos: ['UPDATE'] },
  )
  const conversaConhecida = (id: unknown) => cards().some((n) => n.lead.conversas.some((c) => c.id === id))
  // Prévia nova de uma conversa na tela: recarrega (só com `mensagens.ver`; sem ela, nem assina).
  useRealtime(
    'conversa_previas',
    (p) => {
      if (conversaConhecida((p.new as { conversa_id?: string }).conversa_id)) agendarColunas()
    },
    { ativo: comPrevia, eventos: ['INSERT', 'UPDATE'] },
  )
  // Responsável ou não lidas de uma conversa na tela mudaram (transferência, leitura): recarrega.
  useRealtime(
    'conversas',
    (p) => {
      if (soMeus || conversaConhecida((p.new as { id?: string }).id)) agendarTudo()
    },
    { eventos: ['UPDATE'] },
  )
  useRealtime('lead_tags', (p) => {
    const linha = (p.eventType === 'DELETE' ? p.old : p.new) as { lead_id?: string; tag_id?: string }
    if (linha.lead_id && !leadConhecido(linha.lead_id)) {
      if (!linha.tag_id) return
      // Lead fora do cache ganhou ou perdeu a tag: muda a contagem do Gráfico filtrado por ela.
      pendente.current.contagensTags.add(linha.tag_id)
      // Ganhou: seus negócios podem passar a aparecer nas colunas filtradas por ela.
      if (p.eventType === 'INSERT' && temVarianteDaTag(linha.tag_id)) pendente.current.tags.add(linha.tag_id)
      agendar()
      return
    }
    agendarTudo()
  })
}

/**
 * Põe o card na coluna de destino no lugar que a ordem da coluna dá a ele (sem duplicar) e soma 1 ao total.
 * Se o lugar fica depois do último card carregado e a coluna ainda tem páginas por carregar, o card não
 * entra na lista (aparece quando a página dele carregar); só o total muda.
 */
export function porNoLugar(
  destino: Dados | undefined,
  card: CardNegocio,
  etapaDestino: string,
  funilDestino: string = card.funil_id,
  ordem: OrdemQuadro = ORDEM_PADRAO,
): Dados | undefined {
  if (!destino || destino.pages.length === 0) return destino
  const movido = { ...card, etapa_id: etapaDestino, funil_id: funilDestino }
  const pages = destino.pages.map((p) => ({ ...p, itens: p.itens.filter((l) => l.id !== card.id) }))
  const total = pages[0]!.total
  const carregados = pages.reduce((n, p) => n + p.itens.length, 0)
  const cmp = compararCards(ordem)
  let colocado = false
  for (const p of pages) {
    const i = p.itens.findIndex((l) => cmp(movido, l) < 0)
    if (i >= 0) {
      p.itens = [...p.itens.slice(0, i), movido, ...p.itens.slice(i)]
      colocado = true
      break
    }
  }
  if (!colocado && (total === null || carregados >= total)) {
    const ultima = pages[pages.length - 1]!
    ultima.itens = [...ultima.itens, movido]
  }
  pages[0] = { ...pages[0]!, total: total !== null ? total + 1 : null }
  return { ...destino, pages }
}

/** Comparador da ordem do banco sobre o card (o nome é o do lead). */
function compararCards(ordem: OrdemQuadro): (a: CardNegocio, b: CardNegocio) => number {
  const cmp = compararLeads(ordem)
  const chave = (c: CardNegocio) => ({
    id: c.id,
    nome: c.lead.nome,
    ultima_mensagem_em: c.ultima_mensagem_em,
    criado_em: c.criado_em ?? null,
  })
  return (a, b) => cmp(chave(a), chave(b))
}

/** Remove o card de uma coluna e põe no topo da outra (otimista). */
export function moverNoCache(
  origem: Dados | undefined,
  destino: Dados | undefined,
  negocioId: string,
  etapaDestino: string,
  ordem: OrdemQuadro = ORDEM_PADRAO,
): { origem: Dados | undefined; destino: Dados | undefined } {
  const card = origem?.pages.flatMap((p) => p.itens).find((l) => l.id === negocioId)
  if (!card || !origem) return { origem, destino }
  const novaOrigem: Dados = {
    ...origem,
    pages: origem.pages.map((p, i) => ({
      itens: p.itens.filter((l) => l.id !== negocioId),
      total: i === 0 && p.total !== null ? p.total - 1 : p.total,
    })),
  }
  return { origem: novaOrigem, destino: porNoLugar(destino, card, etapaDestino, card.funil_id, ordem) }
}

export type MoverCard = {
  negocioId: string
  /** Para invalidar a ficha e o histórico do lead. */
  leadId: string
  de: string
  para: string
  /** Funil da etapa de destino (muda quando o card vai para outra aba). */
  funilId: string
  /** Para o toast: "Negócio movido para {funil} · {etapa}". */
  funilNome: string
  etapaNome: string
}

export const ERRO_MOVER = 'Não foi possível mover o negócio. Tente novamente.'

type PosicaoNaOrigem = { chave: QueryKey; pagina: number; indice: number }

/** Tira o card do destino e desfaz o +1 do total que `porNoLugar` somou (card que nem entrou: a recarga acerta). */
export function tirarDoDestino(dados: Dados | undefined, negocioId: string): Dados | undefined {
  if (!dados || !dados.pages.some((p) => p.itens.some((l) => l.id === negocioId))) return dados
  return {
    ...dados,
    pages: dados.pages.map((p, i) => ({
      itens: p.itens.filter((l) => l.id !== negocioId),
      total: i === 0 && p.total !== null ? Math.max(0, p.total - 1) : p.total,
    })),
  }
}

/** Recoloca o card onde estava na origem (página e índice), se ele ainda não voltou por outro caminho. */
export function recolocarNaOrigem(
  dados: Dados | undefined,
  card: CardNegocio,
  pagina: number,
  indice: number,
): Dados | undefined {
  if (!dados || dados.pages.length === 0 || dados.pages.some((p) => p.itens.some((l) => l.id === card.id))) return dados
  const alvo = Math.min(pagina, dados.pages.length - 1)
  return {
    ...dados,
    pages: dados.pages.map((p, i) => {
      const itens = i === alvo ? [...p.itens.slice(0, indice), card, ...p.itens.slice(indice)] : p.itens
      return { itens, total: i === 0 && p.total !== null ? p.total + 1 : p.total }
    }),
  }
}

/**
 * Move o negócio pela API, com atualização otimista em todas as variantes (filtros e ordem) das
 * colunas de origem e destino; no destino, o card entra no lugar que a ordem daquela variante dá a ele. Se falhar, desfaz só este movimento (tira o card do destino e
 * recoloca na origem), sem mexer nos outros cards que tenham sido movidos nesse meio-tempo.
 */
export function useMoverCard() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: CHAVE_MOVER,
    mutationFn: ({ negocioId, para }: MoverCard) => api.post(`/api/negocios/${negocioId}/mover`, { etapaId: para }),
    onMutate: async ({ negocioId, de, para, funilId }) => {
      const prefixos = [[PREFIXO_COLUNAS, de], [PREFIXO_COLUNAS, para]]
      await Promise.all(prefixos.map((k) => qc.cancelQueries({ queryKey: k })))
      const origens = qc.getQueriesData<Dados>({ queryKey: prefixos[0] })
      const destinos = qc.getQueriesData<Dados>({ queryKey: prefixos[1] })
      const posicoes: PosicaoNaOrigem[] = []
      for (const [chave, dados] of origens) {
        dados?.pages.forEach((p, pagina) => {
          const indice = p.itens.findIndex((l) => l.id === negocioId)
          if (indice >= 0) posicoes.push({ chave, pagina, indice })
        })
      }
      const card = origens.flatMap(([, d]) => d?.pages.flatMap((p) => p.itens) ?? []).find((l) => l.id === negocioId)
      if (card) {
        for (const [chave, dados] of origens) qc.setQueryData(chave, moverNoCache(dados, undefined, negocioId, para).origem)
        for (const [chave, dados] of destinos) qc.setQueryData(chave, porNoLugar(dados, card, para, funilId, ordemDaChave(chave)))
      }
      return { card, posicoes, destinos: destinos.map(([chave]) => chave) }
    },
    onSuccess: (_d, v) => toast.success(`Negócio movido para ${v.funilNome} · ${v.etapaNome}`),
    onError: (_e, v, ctx) => {
      if (ctx?.card) {
        const card = ctx.card
        for (const chave of ctx.destinos) qc.setQueryData<Dados>(chave, (d) => tirarDoDestino(d, v.negocioId))
        for (const { chave, pagina, indice } of ctx.posicoes) {
          qc.setQueryData<Dados>(chave, (d) => recolocarNaOrigem(d, card, pagina, indice))
        }
      }
      toast.error(ERRO_MOVER)
    },
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS, v.de] })
      void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS, v.para] })
      void qc.invalidateQueries({ queryKey: [PREFIXO_SOMAS, v.de] })
      void qc.invalidateQueries({ queryKey: [PREFIXO_SOMAS, v.para] })
      void qc.invalidateQueries({ queryKey: [PREFIXO_CONTAGENS] })
      void qc.invalidateQueries({ queryKey: ['negocio', v.negocioId] })
      void qc.invalidateQueries({ queryKey: ['movimentos-negocio', v.negocioId] })
      void qc.invalidateQueries({ queryKey: ['negocios-lead', v.leadId] })
      void qc.invalidateQueries({ queryKey: ['lead-totais', v.leadId] })
      void qc.invalidateQueries({ queryKey: ['movimentos', v.leadId] })
    },
  })
}
