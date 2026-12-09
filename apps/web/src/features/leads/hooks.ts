import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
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
