import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import type { Lead } from '@/lib/tipos'
import { leadIdPorDocumento } from '../ficha/hooks'
import { aplicarFiltrosLeads, intervaloPagina, selectLeads, type FiltrosLeads } from './filtros'

export type ConversaDoLead = {
  id: string
  conexao_id: string
  responsavel_id: string | null
  ultima_mensagem_em: string | null
}

export type LinhaLeadDados = Pick<
  Lead,
  'id' | 'nome' | 'telefone' | 'funil_id' | 'etapa_id' | 'ultima_mensagem_em' | 'criado_em'
> & {
  /** Opcional nos testes; a consulta sempre traz. */
  foto_path?: string | null
  aniversario_dia?: number | null
  aniversario_mes?: number | null
  lead_tags: { tag_id: string }[]
  conversas: ConversaDoLead[]
}

export type PaginaLeads = {
  itens: LinhaLeadDados[]
  total: number
  /** A página pedida passou do fim (ex.: leads saíram do filtro). */
  foraDoFim: boolean
}

export function useLeads(filtros: FiltrosLeads, pagina: number) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['leads', filtros, pagina],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<PaginaLeads> => {
      const base = supabase
        .from('leads')
        .select(selectLeads(Boolean(filtros.tagId)), { count: 'exact' })
        .abortSignal(signal)
      const documentoLeadId = await leadIdPorDocumento(qc, filtros.busca)
      const q = aplicarFiltrosLeads(base, filtros, new Date(), documentoLeadId)
      const { de, ate } = intervaloPagina(pagina)
      const { data, error, count } = await q.range(de, ate)
      if (error) {
        // PostgREST responde 416 quando o offset passa do total.
        if (error.code === 'PGRST103') return { itens: [], total: 0, foraDoFim: true }
        throw error
      }
      const itens = (data as unknown as (LinhaLeadDados & { filtro?: unknown })[]).map(({ filtro: _f, ...l }) => l)
      const total = count ?? itens.length
      return { itens, total, foraDoFim: pagina > 1 && itens.length === 0 && total > 0 }
    },
  })
}

/** Prefixos das consultas que mostram leads, conversas ou contagens (invalidadas ao excluir um lead). */
const AFETADAS_POR_EXCLUSAO = [
  'leads',
  'lead',
  'movimentos',
  'conversas',
  'conversa',
  'conversas-lead',
  'nao-lidas',
  'funil-leads',
  'funil-contagens',
] as const

/** Exclui o lead de vez (conversas, mensagens, tags e mídias vão junto). Exige `leads.excluir`. */
export function useExcluirLead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (leadId: string) => api.delete(`/api/leads/${leadId}`),
    onSuccess: (_r, leadId) => {
      qc.removeQueries({ queryKey: ['lead', leadId] })
      for (const prefixo of AFETADAS_POR_EXCLUSAO) void qc.invalidateQueries({ queryKey: [prefixo] })
    },
  })
}

/** `GET /api/leads/:id/exclusao`: só exclui quem vê todas as conversas do lead. */
/** `conversas` vem `null` quando `podeExcluir` é false (não revela quantas existem). */
export type AvaliacaoExclusao = { podeExcluir: boolean; motivo: string | null; conversas: number | null }

export function useExclusaoLead(leadId: string | null) {
  return useQuery({
    queryKey: ['lead-exclusao', leadId],
    enabled: Boolean(leadId),
    staleTime: 0,
    gcTime: 0,
    queryFn: ({ signal }) => api.get<AvaliacaoExclusao>(`/api/leads/${leadId}/exclusao`, signal),
  })
}
