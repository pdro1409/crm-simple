import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { aplicarAlcanceLeads, embedAlcanceLeads } from '@/lib/alcance'
import { api } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import type { Lead } from '@/lib/tipos'
import { useAlcanceLeads } from '../auth/sessao'
import { leadIdPorDocumento } from '../ficha/hooks'
import { aplicarFiltrosLeads, intervaloPagina, selectLeads, type FiltrosLeads } from './filtros'
import type { SituacaoConversa } from '../atendimento/situacao'

export type ConversaDoLead = {
  id: string
  conexao_id: string
  responsavel_id: string | null
  /** O "Atendente ▸" só age em conversa aberta ou em espera. Opcional nos testes. */
  situacao?: SituacaoConversa
  ultima_mensagem_em: string | null
}

export type TotaisLinha = { ganho: number; em_aberto: number }

export type LinhaLeadDados = Pick<Lead, 'id' | 'nome' | 'telefone' | 'ultima_mensagem_em' | 'criado_em'> & {
  /** Opcional nos testes; a consulta sempre traz. */
  foto_path?: string | null
  aniversario_dia?: number | null
  aniversario_mes?: number | null
  lead_tags: { tag_id: string }[]
  conversas: ConversaDoLead[]
  /** Soma dos negócios ganhos e abertos (embed `lead_totais`; lead sem negócio vem com zeros). */
  totais: TotaisLinha
}

type TotaisBrutos = { ganho: number | null; em_aberto: number | null }
type LeadBruto = Omit<LinhaLeadDados, 'totais'> & { filtro?: unknown; filtro_negocio?: unknown; alcance_negocio?: unknown }

const totaisDe = (t: TotaisBrutos | null | undefined): TotaisLinha => ({ ganho: t?.ganho ?? 0, em_aberto: t?.em_aberto ?? 0 })

/** Linha crua do PostgREST (`leads` com o embed para-um `totais`) → linha da lista. */
export function linhaDaConsulta(bruta: unknown): LinhaLeadDados {
  const {
    filtro: _f,
    filtro_negocio: _n,
    alcance_negocio: _a,
    totais,
    ...l
  } = bruta as LeadBruto & { totais?: TotaisBrutos | null }
  return { ...l, totais: totaisDe(totais) }
}

export type PaginaLeads = {
  itens: LinhaLeadDados[]
  total: number
  /** A página pedida passou do fim (ex.: leads saíram do filtro). */
  foraDoFim: boolean
}

/**
 * Página da tela de Leads. O alcance do cargo ("dos funis": algum negócio num funil do alcance; "meus": atendente
 * principal) entra na consulta e na chave.
 */
export function useLeads(filtros: FiltrosLeads, pagina: number) {
  const qc = useQueryClient()
  const { alcance, usuarioId, chave } = useAlcanceLeads()
  return useQuery({
    queryKey: ['leads', filtros, pagina, chave],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<PaginaLeads> => {
      const base = aplicarAlcanceLeads(
        supabase.from('leads').select(selectLeads(filtros) + embedAlcanceLeads(alcance), { count: 'exact' }),
        alcance,
        usuarioId,
      ).abortSignal(signal)
      const documentoLeadId = await leadIdPorDocumento(qc, filtros.busca)
      const q = aplicarFiltrosLeads(base, filtros, new Date(), documentoLeadId)
      const { de, ate } = intervaloPagina(pagina)
      const { data, error, count } = await q.range(de, ate)
      if (error) {
        // PostgREST responde 416 quando o offset passa do total.
        if (error.code === 'PGRST103') return { itens: [], total: 0, foraDoFim: true }
        throw error
      }
      const itens = (data as unknown[]).map((l) => linhaDaConsulta(l))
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
  'funil-somas',
  'funil-contagens',
  'negocio',
  'negocios-lead',
  'lead-totais',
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
