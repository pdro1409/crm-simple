import { useEffect, useRef } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { api, ApiError, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Conversa } from '@/lib/tipos'
import { aplicarFiltrosConversas, selectConversas, type FiltrosInbox } from './filtros'

export const TAMANHO_PAGINA_CONVERSAS = 30

export type LeadResumo = { id: string; nome: string | null; telefone: string; lead_tags: { tag_id: string }[] }

export type ConversaItem = Pick<
  Conversa,
  'id' | 'lead_id' | 'conexao_id' | 'responsavel_id' | 'nao_lidas' | 'ultima_mensagem_em' | 'ultima_mensagem_previa'
> & { lead: LeadResumo }

export function useConversas(filtros: FiltrosInbox, usuarioId: string) {
  return useInfiniteQuery({
    queryKey: ['conversas', filtros, usuarioId],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<ConversaItem[]> => {
      const base = supabase
        .from('conversas')
        .select(selectConversas(Boolean(filtros.tagId)))
        .abortSignal(signal)
      const { data, error } = await aplicarFiltrosConversas(base, filtros, usuarioId)
        .order('ultima_mensagem_em', { ascending: false, nullsFirst: false })
        .order('id')
        .range(pageParam, pageParam + TAMANHO_PAGINA_CONVERSAS - 1)
      if (error) throw error
      return (data as unknown as (ConversaItem & { lead: LeadResumo & { filtro?: unknown } })[]).map(
        ({ lead: { filtro: _f, ...lead }, ...c }) => ({ ...c, lead }),
      )
    },
    getNextPageParam: (ultima, todas) =>
      ultima.length === TAMANHO_PAGINA_CONVERSAS ? todas.length * TAMANHO_PAGINA_CONVERSAS : undefined,
  })
}

/** Realtime: qualquer mudança em conversas/leads/tags recarrega a lista (com folga de 400 ms). */
export function useConversasTempoReal() {
  const qc = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const agendar = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void qc.invalidateQueries({ queryKey: ['conversas'] }), 400)
  }

  function conhecida(campo: 'id' | 'lead_id', valor: unknown): boolean {
    const dados = qc.getQueriesData<InfiniteData<ConversaItem[]>>({ queryKey: ['conversas'] })
    return dados.some(([, d]) => d?.pages.some((p) => p.some((c) => c[campo] === valor)))
  }

  const ressincronizar = () => void qc.invalidateQueries({ queryKey: ['conversas'] })
  useRealtime(
    'conversas',
    (p) => {
      if (p.eventType === 'DELETE') {
        if (conhecida('id', (p.old as { id?: string }).id)) agendar()
        return
      }
      agendar()
    },
    { aoReconectar: ressincronizar },
  )
  useRealtime('leads', (p) => {
    const id = p.eventType === 'DELETE' ? (p.old as { id?: string }).id : (p.new as { id?: string }).id
    if (conhecida('lead_id', id)) agendar()
  })
  useRealtime('lead_tags', (p) => {
    const leadId = p.eventType === 'DELETE' ? (p.old as { lead_id?: string }).lead_id : (p.new as { lead_id?: string }).lead_id
    if (!leadId || conhecida('lead_id', leadId)) agendar()
  })
}

export type ConversaDetalhe = Conversa & { lead: { id: string; nome: string | null; telefone: string } }

export function useConversa(conversaId: string | undefined) {
  const qc = useQueryClient()
  const consulta = useQuery({
    queryKey: ['conversa', conversaId],
    enabled: Boolean(conversaId),
    queryFn: async (): Promise<ConversaDetalhe | null> => {
      const { data, error } = await supabase
        .from('conversas')
        .select('*, lead:leads!inner(id, nome, telefone)')
        .eq('id', conversaId!)
        .maybeSingle()
      if (error) throw error
      return data as ConversaDetalhe | null
    },
  })

  useRealtime(
    'conversas',
    (p) => {
      if (p.eventType !== 'UPDATE') return
      qc.setQueryData<ConversaDetalhe | null>(['conversa', conversaId], (c) => (c ? { ...c, ...(p.new as Conversa) } : c))
    },
    {
      filtro: `id=eq.${conversaId}`,
      ativo: Boolean(conversaId),
      eventos: ['UPDATE'],
      aoReconectar: () => void qc.invalidateQueries({ queryKey: ['conversa', conversaId] }),
    },
  )
  useRealtime(
    'leads',
    (p) => {
      if (p.eventType !== 'UPDATE') return
      const novo = p.new as { nome: string | null }
      qc.setQueryData<ConversaDetalhe | null>(['conversa', conversaId], (c) =>
        c ? { ...c, lead: { ...c.lead, nome: novo.nome } } : c,
      )
    },
    { filtro: `id=eq.${consulta.data?.lead_id}`, ativo: Boolean(consulta.data?.lead_id), eventos: ['UPDATE'] },
  )
  return consulta
}

function useInvalidarConversa() {
  const qc = useQueryClient()
  return (conversaId: string) => {
    void qc.invalidateQueries({ queryKey: ['conversa', conversaId] })
    void qc.invalidateQueries({ queryKey: ['conversas'] })
  }
}

/**
 * Erro em Assumir/Transferir. 409 (outro assumiu antes) e 404 (deixou de ser visível) recarregam a
 * conversa e a lista: se ela sumiu, `useConversa` vira `null` e a tela mostra "Conversa indisponível".
 */
export function conversaMudouNoServidor(erro: unknown): boolean {
  return erro instanceof ApiError && (erro.status === 409 || erro.status === 404)
}

function useAoFalharNaConversa() {
  const invalidar = useInvalidarConversa()
  return (erro: unknown, conversaId: string) => {
    avisarErro(erro)
    if (conversaMudouNoServidor(erro)) invalidar(conversaId)
  }
}

export function useMarcarLida() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (conversaId: string) => api.post(`/api/conversas/${conversaId}/lida`),
    onSuccess: (_d, conversaId) => {
      qc.setQueryData<ConversaDetalhe | null>(['conversa', conversaId], (c) => (c ? { ...c, nao_lidas: 0 } : c))
      qc.setQueriesData<InfiniteData<ConversaItem[]>>({ queryKey: ['conversas'] }, (d) =>
        d
          ? { ...d, pages: d.pages.map((p) => p.map((c) => (c.id === conversaId ? { ...c, nao_lidas: 0 } : c))) }
          : d,
      )
    },
  })
}

export function useAssumir() {
  const invalidar = useInvalidarConversa()
  const aoFalhar = useAoFalharNaConversa()
  return useMutation({
    mutationFn: (conversaId: string) => api.post(`/api/conversas/${conversaId}/assumir`),
    onSuccess: (_d, id) => invalidar(id),
    onError: (e, id) => aoFalhar(e, id),
  })
}

export function useTransferir() {
  const invalidar = useInvalidarConversa()
  const aoFalhar = useAoFalharNaConversa()
  return useMutation({
    mutationFn: ({ conversaId, usuarioId }: { conversaId: string; usuarioId: string }) =>
      api.post(`/api/conversas/${conversaId}/transferir`, { usuarioId }),
    onSuccess: (_d, v) => invalidar(v.conversaId),
    onError: (e, v) => aoFalhar(e, v.conversaId),
  })
}
