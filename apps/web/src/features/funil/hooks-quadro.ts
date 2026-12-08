import { useEffect, useRef } from 'react'
import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData, type QueryKey } from '@tanstack/react-query'
import { api, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Lead } from '@/lib/tipos'

export const TAMANHO_COLUNA = 50

export type CardLead = Pick<Lead, 'id' | 'nome' | 'telefone' | 'etapa_id' | 'funil_id' | 'ultima_mensagem_em'> & {
  lead_tags: { tag_id: string }[]
  conversas: { id: string; ultima_mensagem_previa: string | null; ultima_mensagem_em: string | null }[]
}

export type PaginaColuna = { itens: CardLead[]; total: number | null }
type Dados = InfiniteData<PaginaColuna, number>

export const chaveColuna = (etapaId: string, tagId: string | null): QueryKey => ['funil-leads', etapaId, tagId]

/** Conversa visível mais recente do lead (fonte da prévia e destino do clique). */
export function conversaMaisRecente(card: Pick<CardLead, 'conversas'>) {
  let melhor: CardLead['conversas'][number] | null = null
  for (const c of card.conversas) {
    if (!melhor || (c.ultima_mensagem_em ?? '') > (melhor.ultima_mensagem_em ?? '')) melhor = c
  }
  return melhor
}

export function useColuna(etapaId: string, tagId: string | null) {
  return useInfiniteQuery({
    queryKey: chaveColuna(etapaId, tagId),
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<PaginaColuna> => {
      const select = `id, nome, telefone, etapa_id, funil_id, ultima_mensagem_em, lead_tags(tag_id), conversas(id, ultima_mensagem_previa, ultima_mensagem_em)${
        tagId ? ', filtro:lead_tags!inner(tag_id)' : ''
      }`
      let q = supabase
        .from('leads')
        .select(select, { count: pageParam === 0 ? 'exact' : undefined })
        .eq('etapa_id', etapaId)
        .abortSignal(signal)
      if (tagId) q = q.eq('filtro.tag_id', tagId)
      const { data, error, count } = await q
        .order('ultima_mensagem_em', { ascending: false, nullsFirst: false })
        .order('id')
        .range(pageParam, pageParam + TAMANHO_COLUNA - 1)
      if (error) throw error
      const itens = (data as unknown as (CardLead & { filtro?: unknown })[]).map(({ filtro: _f, ...l }) => l)
      return { itens, total: count ?? null }
    },
    getNextPageParam: (ultima, todas) =>
      ultima.itens.length === TAMANHO_COLUNA ? todas.length * TAMANHO_COLUNA : undefined,
  })
}

export function totalDaColuna(d: InfiniteData<PaginaColuna, unknown> | undefined): number | null {
  return d?.pages[0]?.total ?? null
}

/** Realtime de `leads`: recarrega as colunas (com folga). DELETE de id desconhecido é ignorado. */
export function useQuadroTempoReal() {
  const qc = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const agendar = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void qc.invalidateQueries({ queryKey: ['funil-leads'] }), 500)
  }
  const conhecido = (id: unknown) =>
    qc
      .getQueriesData<Dados>({ queryKey: ['funil-leads'] })
      .some(([, d]) => d?.pages.some((p) => p.itens.some((l) => l.id === id)))

  useRealtime(
    'leads',
    (p) => {
      if (p.eventType === 'DELETE' && !conhecido((p.old as { id?: string }).id)) return
      agendar()
    },
    { aoReconectar: () => void qc.invalidateQueries({ queryKey: ['funil-leads'] }) },
  )
  useRealtime('lead_tags', (p) => {
    const leadId = p.eventType === 'DELETE' ? (p.old as { lead_id?: string }).lead_id : (p.new as { lead_id?: string }).lead_id
    if (leadId && !conhecido(leadId)) return
    agendar()
  })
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
  let novoDestino = destino
  if (destino) {
    const [primeira, ...resto] = destino.pages
    novoDestino = {
      ...destino,
      pages: primeira
        ? [
            {
              itens: [{ ...card, etapa_id: etapaDestino }, ...primeira.itens.filter((l) => l.id !== leadId)],
              total: primeira.total !== null ? primeira.total + 1 : null,
            },
            ...resto,
          ]
        : destino.pages,
    }
  }
  return { origem: novaOrigem, destino: novoDestino }
}

export function useMoverCard(tagId: string | null) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ leadId, para }: { leadId: string; de: string; para: string }) =>
      api.post(`/api/leads/${leadId}/mover`, { etapaId: para }),
    onMutate: async ({ leadId, de, para }) => {
      const kDe = chaveColuna(de, tagId)
      const kPara = chaveColuna(para, tagId)
      await Promise.all([qc.cancelQueries({ queryKey: kDe }), qc.cancelQueries({ queryKey: kPara })])
      const antes = { de: qc.getQueryData<Dados>(kDe), para: qc.getQueryData<Dados>(kPara) }
      const r = moverNoCache(antes.de, antes.para, leadId, para)
      qc.setQueryData(kDe, r.origem)
      qc.setQueryData(kPara, r.destino)
      return { antes, kDe, kPara }
    },
    onError: (e, _v, ctx) => {
      if (ctx) {
        qc.setQueryData(ctx.kDe, ctx.antes.de)
        qc.setQueryData(ctx.kPara, ctx.antes.para)
      }
      avisarErro(e)
    },
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: ['lead', v.leadId] })
      void qc.invalidateQueries({ queryKey: ['movimentos', v.leadId] })
    },
  })
}
