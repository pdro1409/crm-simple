import { useEffect, useRef } from 'react'
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryKey,
} from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/lib/api'
import { previaDoEmbed } from '@/lib/previas'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Lead } from '@/lib/tipos'
import { leadIdPorDocumento } from '../ficha/hooks'
import { aplicarFiltrosQuadro, chaveFiltros, selectCards, temFiltro, type FiltrosQuadro } from './filtros-funil'

export { filtroBuscaLeads, SEM_FILTROS, temFiltro, type FiltrosQuadro } from './filtros-funil'

export const TAMANHO_COLUNA = 50

export type ConversaCard = {
  id: string
  conexao_id: string | null
  /** Prévia da última mensagem (`conversa_previas`); `null` sem `mensagens.ver` ou antes da 1ª mensagem. */
  previa: string | null
  ultima_mensagem_em: string | null
  responsavel_id: string | null
  conexoes?: { nome: string } | null
}

export type CardLead = Pick<Lead, 'id' | 'nome' | 'telefone' | 'etapa_id' | 'funil_id' | 'ultima_mensagem_em'> & {
  /** Caminho da foto no bucket `fotos-leads` (opcional até a coluna existir em todo ambiente). */
  foto_path?: string | null
  /** Atendente principal do lead (`leads.responsavel_id`); opcional em selects antigos. */
  responsavel_id?: string | null
  lead_tags: { tag_id: string }[]
  conversas: ConversaCard[]
}

/** Ordem dos cards dentro da coluna, pela última mensagem. */
export type OrdemColuna = 'recentes' | 'antigos'

export type PaginaColuna = { itens: CardLead[]; total: number | null }
type Dados = InfiniteData<PaginaColuna, number>

/** Prefixo das colunas: o Realtime e o botão de atualizar invalidam por ele. */
export const PREFIXO_COLUNAS = 'funil-leads'
export const PREFIXO_CONTAGENS = 'funil-contagens'

/** A busca entra saneada na chave, para que "Ana" e " Ana " sejam a mesma consulta. */
export const chaveColuna = (
  etapaId: string,
  filtros: FiltrosQuadro,
  ordem: OrdemColuna = 'recentes',
  comPrevia = true,
): QueryKey => [PREFIXO_COLUNAS, etapaId, ...chaveFiltros(filtros), ordem, comPrevia]

export type EstadoQuadro = 'carregando' | 'com-leads' | 'funil-vazio' | 'nada-encontrado'

/**
 * Situação do quadro inteiro a partir do total de cada coluna (`null` = ainda carregando ou com erro).
 * Só declara vazio quando todas as colunas responderam 0.
 */
export function estadoDoQuadro(totais: (number | null | undefined)[], filtros: FiltrosQuadro): EstadoQuadro {
  if (totais.some((t) => typeof t === 'number' && t > 0)) return 'com-leads'
  if (totais.length === 0 || totais.some((t) => typeof t !== 'number')) return 'carregando'
  return temFiltro(filtros) ? 'nada-encontrado' : 'funil-vazio'
}

/** Conversa visível mais recente do lead (fonte da prévia, da conexão e destino do clique). */
export function conversaMaisRecente<C extends Pick<ConversaCard, 'ultima_mensagem_em'>>(card: { conversas: C[] }): C | null {
  let melhor: C | null = null
  for (const c of card.conversas) {
    if (!melhor || (c.ultima_mensagem_em ?? '') > (melhor.ultima_mensagem_em ?? '')) melhor = c
  }
  return melhor
}

export function useColuna(etapaId: string, filtros: FiltrosQuadro, ordem: OrdemColuna = 'recentes', comPrevia = true) {
  const qc = useQueryClient()
  return useInfiniteQuery({
    queryKey: chaveColuna(etapaId, filtros, ordem, comPrevia),
    placeholderData: keepPreviousData,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<PaginaColuna> => {
      const base = supabase
        .from('leads')
        .select(selectCards(filtros, comPrevia), { count: pageParam === 0 ? 'exact' : undefined })
        .eq('etapa_id', etapaId)
        .abortSignal(signal)
      const documentoLeadId = await leadIdPorDocumento(qc, filtros.busca)
      const { data, error, count } = await aplicarFiltrosQuadro(base, filtros, new Date(), documentoLeadId)
        .order('ultima_mensagem_em', { ascending: ordem === 'antigos', nullsFirst: false })
        .order('id')
        .range(pageParam, pageParam + TAMANHO_COLUNA - 1)
      if (error) throw error
      type Linha = Omit<CardLead, 'conversas'> & {
        filtro_tag?: unknown
        filtro_conversa?: unknown
        conversas: (Omit<ConversaCard, 'previa'> & { previas?: Parameters<typeof previaDoEmbed>[0] })[]
      }
      const itens = (data as unknown as Linha[]).map(({ filtro_tag: _t, filtro_conversa: _c, conversas, ...l }) => ({
        ...l,
        conversas: conversas.map(({ previas, ...c }) => ({ ...c, previa: previaDoEmbed(previas) })),
      }))
      return { itens, total: count ?? null }
    },
    getNextPageParam: (ultima, todas) =>
      ultima.itens.length === TAMANHO_COLUNA ? todas.length * TAMANHO_COLUNA : undefined,
  })
}

export function totalDaColuna(d: InfiniteData<PaginaColuna, unknown> | undefined): number | null {
  return d?.pages[0]?.total ?? null
}

/** Total de leads por funil (sem filtros), para as abas e o cabeçalho. Uma contagem `head` por funil. */
export function useContagensFunis(funilIds: string[]) {
  return useQuery({
    queryKey: [PREFIXO_CONTAGENS, funilIds],
    enabled: funilIds.length > 0,
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<Record<string, number>> => {
      const pares = await Promise.all(
        funilIds.map(async (id) => {
          const { count, error } = await supabase
            .from('leads')
            .select('id', { count: 'exact', head: true })
            .eq('funil_id', id)
            .abortSignal(signal)
          if (error) throw error
          return [id, count ?? 0] as const
        }),
      )
      return Object.fromEntries(pares)
    },
  })
}

/** Chave das mutações de mover card: o Realtime espera elas terminarem antes de recarregar as colunas. */
export const CHAVE_MOVER: QueryKey = ['mover-card']

/** Posição do `tagId` na chave da coluna (ver `chaveColuna` e `chaveFiltros`). */
const INDICE_TAG_NA_CHAVE = 4

/**
 * Realtime de `leads` e `lead_tags`: recarrega as colunas e as contagens (com folga). DELETE de id
 * desconhecido é ignorado. Tag nova num lead fora do cache só recarrega as colunas filtradas por ela.
 * Enquanto um card está sendo movido, a recarga espera: refazer a consulta antes da API responder traria
 * o card de volta para a coluna de origem.
 */
export function useQuadroTempoReal(comPrevia = false) {
  const qc = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pendente = useRef<{ tudo: boolean; tags: Set<string> }>({ tudo: false, tags: new Set() })
  useEffect(() => () => clearTimeout(timer.current), [])
  const recarregar = () => {
    if (qc.isMutating({ mutationKey: CHAVE_MOVER }) > 0) {
      agendar()
      return
    }
    const { tudo, tags } = pendente.current
    pendente.current = { tudo: false, tags: new Set() }
    if (tudo) {
      void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS] })
      void qc.invalidateQueries({ queryKey: [PREFIXO_CONTAGENS] })
      return
    }
    if (tags.size > 0) {
      void qc.invalidateQueries({
        queryKey: [PREFIXO_COLUNAS],
        predicate: (q) => tags.has(q.queryKey[INDICE_TAG_NA_CHAVE] as string),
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
  const conhecido = (id: unknown) =>
    qc
      .getQueriesData<Dados>({ queryKey: [PREFIXO_COLUNAS] })
      .some(([, d]) => d?.pages.some((p) => p.itens.some((l) => l.id === id)))
  const temVarianteDaTag = (tagId: string) =>
    qc.getQueryCache().findAll({ queryKey: [PREFIXO_COLUNAS] }).some((q) => q.queryKey[INDICE_TAG_NA_CHAVE] === tagId)

  useRealtime(
    'leads',
    (p) => {
      if (p.eventType === 'DELETE' && !conhecido((p.old as { id?: string }).id)) return
      agendarTudo()
    },
    { aoReconectar: agendarTudo },
  )
  const conversaConhecida = (id: unknown) =>
    qc
      .getQueriesData<Dados>({ queryKey: [PREFIXO_COLUNAS] })
      .some(([, d]) => d?.pages.some((p) => p.itens.some((l) => l.conversas.some((c) => c.id === id))))
  // Prévia nova de uma conversa na tela: recarrega (só com `mensagens.ver`; sem ela, nem assina).
  useRealtime(
    'conversa_previas',
    (p) => {
      if (conversaConhecida((p.new as { conversa_id?: string }).conversa_id)) agendarTudo()
    },
    { ativo: comPrevia, eventos: ['INSERT', 'UPDATE'] },
  )
  useRealtime('lead_tags', (p) => {
    const linha = (p.eventType === 'DELETE' ? p.old : p.new) as { lead_id?: string; tag_id?: string }
    if (linha.lead_id && !conhecido(linha.lead_id)) {
      // Lead fora do cache ganhou uma tag: pode passar a aparecer nas colunas filtradas por ela.
      if (p.eventType === 'INSERT' && linha.tag_id && temVarianteDaTag(linha.tag_id)) {
        pendente.current.tags.add(linha.tag_id)
        agendar()
      }
      return
    }
    agendarTudo()
  })
}

/** Põe o card no topo da primeira página da coluna (sem duplicar) e soma 1 ao total. */
export function porNoTopo(
  destino: Dados | undefined,
  card: CardLead,
  etapaDestino: string,
  funilDestino: string = card.funil_id,
): Dados | undefined {
  const [primeira, ...resto] = destino?.pages ?? []
  if (!destino || !primeira) return destino
  return {
    ...destino,
    pages: [
      {
        itens: [{ ...card, etapa_id: etapaDestino, funil_id: funilDestino }, ...primeira.itens.filter((l) => l.id !== card.id)],
        total: primeira.total !== null ? primeira.total + 1 : null,
      },
      ...resto,
    ],
  }
}

/** Remove o card de uma coluna e põe no topo da outra (otimista). */
export function moverNoCache(
  origem: Dados | undefined,
  destino: Dados | undefined,
  leadId: string,
  etapaDestino: string,
): { origem: Dados | undefined; destino: Dados | undefined } {
  const card = origem?.pages.flatMap((p) => p.itens).find((l) => l.id === leadId)
  if (!card || !origem) return { origem, destino }
  const novaOrigem: Dados = {
    ...origem,
    pages: origem.pages.map((p, i) => ({
      itens: p.itens.filter((l) => l.id !== leadId),
      total: i === 0 && p.total !== null ? p.total - 1 : p.total,
    })),
  }
  return { origem: novaOrigem, destino: porNoTopo(destino, card, etapaDestino) }
}

export type MoverCard = {
  leadId: string
  de: string
  para: string
  /** Funil da etapa de destino (muda quando o card vai para outra aba). */
  funilId: string
  /** Para o toast: "Lead movido para {funil} · {etapa}". */
  funilNome: string
  etapaNome: string
}

export const ERRO_MOVER = 'Não foi possível mover o lead. Tente novamente.'

type PosicaoNaOrigem = { chave: QueryKey; pagina: number; indice: number }

/** Tira o card do destino; desfaz o +1 do total se foi `porNoTopo` que o colocou lá. */
export function tirarDoDestino(dados: Dados | undefined, leadId: string): Dados | undefined {
  if (!dados || !dados.pages.some((p) => p.itens.some((l) => l.id === leadId))) return dados
  return {
    ...dados,
    pages: dados.pages.map((p, i) => ({
      itens: p.itens.filter((l) => l.id !== leadId),
      total: i === 0 && p.total !== null ? Math.max(0, p.total - 1) : p.total,
    })),
  }
}

/** Recoloca o card onde estava na origem (página e índice), se ele ainda não voltou por outro caminho. */
export function recolocarNaOrigem(
  dados: Dados | undefined,
  card: CardLead,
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
 * Move o lead pela API, com atualização otimista em todas as variantes (filtros e ordem) das
 * colunas de origem e destino. Se falhar, desfaz só este movimento (tira o card do destino e
 * recoloca na origem), sem mexer nos outros cards que tenham sido movidos nesse meio-tempo.
 */
export function useMoverCard() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: CHAVE_MOVER,
    mutationFn: ({ leadId, para }: MoverCard) => api.post(`/api/leads/${leadId}/mover`, { etapaId: para }),
    onMutate: async ({ leadId, de, para, funilId }) => {
      const prefixos = [[PREFIXO_COLUNAS, de], [PREFIXO_COLUNAS, para]]
      await Promise.all(prefixos.map((k) => qc.cancelQueries({ queryKey: k })))
      const origens = qc.getQueriesData<Dados>({ queryKey: prefixos[0] })
      const destinos = qc.getQueriesData<Dados>({ queryKey: prefixos[1] })
      const posicoes: PosicaoNaOrigem[] = []
      for (const [chave, dados] of origens) {
        dados?.pages.forEach((p, pagina) => {
          const indice = p.itens.findIndex((l) => l.id === leadId)
          if (indice >= 0) posicoes.push({ chave, pagina, indice })
        })
      }
      const card = origens.flatMap(([, d]) => d?.pages.flatMap((p) => p.itens) ?? []).find((l) => l.id === leadId)
      if (card) {
        for (const [chave, dados] of origens) qc.setQueryData(chave, moverNoCache(dados, undefined, leadId, para).origem)
        for (const [chave, dados] of destinos) qc.setQueryData(chave, porNoTopo(dados, card, para, funilId))
      }
      return { card, posicoes, destinos: destinos.map(([chave]) => chave) }
    },
    onSuccess: (_d, v) => toast.success(`Lead movido para ${v.funilNome} · ${v.etapaNome}`),
    onError: (_e, v, ctx) => {
      if (ctx?.card) {
        const card = ctx.card
        for (const chave of ctx.destinos) qc.setQueryData<Dados>(chave, (d) => tirarDoDestino(d, v.leadId))
        for (const { chave, pagina, indice } of ctx.posicoes) {
          qc.setQueryData<Dados>(chave, (d) => recolocarNaOrigem(d, card, pagina, indice))
        }
      }
      toast.error(ERRO_MOVER)
    },
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS, v.de] })
      void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS, v.para] })
      void qc.invalidateQueries({ queryKey: [PREFIXO_CONTAGENS] })
      void qc.invalidateQueries({ queryKey: ['lead', v.leadId] })
      void qc.invalidateQueries({ queryKey: ['movimentos', v.leadId] })
    },
  })
}
