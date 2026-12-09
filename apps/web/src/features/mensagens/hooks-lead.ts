import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { CorTag, Lead } from '@/lib/tipos'

/** Colunas que o front pode ler (todas menos `documento`, que a RLS esconde). */
export const COLUNAS_FICHA =
  'id, nome, telefone, funil_id, etapa_id, foto_path, criado_em, email, aniversario_dia, aniversario_mes, aniversario_ano, documento_mascarado, empresa, cep, logradouro, numero, complemento, bairro, cidade, uf'

export type LeadDetalhe = Pick<
  Lead,
  | 'id'
  | 'nome'
  | 'telefone'
  | 'funil_id'
  | 'etapa_id'
  | 'foto_path'
  | 'criado_em'
  | 'email'
  | 'aniversario_dia'
  | 'aniversario_mes'
  | 'aniversario_ano'
  | 'documento_mascarado'
  | 'empresa'
  | 'cep'
  | 'logradouro'
  | 'numero'
  | 'complemento'
  | 'bairro'
  | 'cidade'
  | 'uf'
> & { lead_tags: { tag_id: string }[] }

/** DELETE de `lead_tags` (sem filtro): tira a tag do lead em cache; qualquer outro lead ou tag é ignorado. */
export function removerTagDoCache(
  lead: LeadDetalhe | null | undefined,
  leadId: string | undefined,
  tagId: string | undefined,
): LeadDetalhe | null | undefined {
  if (!lead || lead.id !== leadId || !lead.lead_tags.some((t) => t.tag_id === tagId)) return lead
  return { ...lead, lead_tags: lead.lead_tags.filter((t) => t.tag_id !== tagId) }
}

export function useLead(leadId: string | undefined) {
  const qc = useQueryClient()
  const consulta = useQuery({
    queryKey: ['lead', leadId],
    enabled: Boolean(leadId),
    queryFn: async (): Promise<LeadDetalhe | null> => {
      const { data, error } = await supabase
        .from('leads')
        .select(`${COLUNAS_FICHA}, lead_tags(tag_id)`)
        .eq('id', leadId!)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })
  const ativo = Boolean(leadId)
  const invalidar = () => void qc.invalidateQueries({ queryKey: ['lead', leadId] })
  const ressincronizar = () => {
    invalidar()
    void qc.invalidateQueries({ queryKey: ['movimentos', leadId] })
  }
  useRealtime('leads', (p) => p.eventType === 'UPDATE' && invalidar(), {
    filtro: `id=eq.${leadId}`,
    ativo,
    eventos: ['UPDATE'],
    aoReconectar: ressincronizar,
  })
  useRealtime('lead_tags', invalidar, { filtro: `lead_id=eq.${leadId}`, ativo, eventos: ['INSERT', 'UPDATE'] })
  // DELETE com filtro não chega (sem replica identity full): assinatura sem filtro, ignorando o que não está no cache.
  useRealtime(
    'lead_tags',
    (p) => {
      if (p.eventType !== 'DELETE' || !leadId) return
      const velho = p.old as { lead_id?: string; tag_id?: string }
      qc.setQueryData<LeadDetalhe | null>(['lead', leadId], (l) => removerTagDoCache(l, velho.lead_id, velho.tag_id))
    },
    { ativo, eventos: ['DELETE'] },
  )
  useRealtime('lead_movimentos', () => void qc.invalidateQueries({ queryKey: ['movimentos', leadId] }), {
    filtro: `lead_id=eq.${leadId}`,
    ativo,
  })
  return consulta
}

export function useMovimentos(leadId: string | undefined) {
  return useQuery({
    queryKey: ['movimentos', leadId],
    enabled: Boolean(leadId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lead_movimentos')
        .select('*')
        .eq('lead_id', leadId!)
        .order('criado_em', { ascending: false })
        .limit(50)
      if (error) throw error
      return data
    },
  })
}

function useAoMudarLead() {
  const qc = useQueryClient()
  return (leadId: string) => {
    void qc.invalidateQueries({ queryKey: ['lead', leadId] })
    void qc.invalidateQueries({ queryKey: ['movimentos', leadId] })
    void qc.invalidateQueries({ queryKey: ['conversas'] })
    void qc.invalidateQueries({ queryKey: ['conversa'] })
    void qc.invalidateQueries({ queryKey: ['funil-leads'] })
  }
}

export function useRenomearLead() {
  const aoMudar = useAoMudarLead()
  return useMutation({
    mutationFn: ({ leadId, nome }: { leadId: string; nome: string }) => api.patch(`/api/leads/${leadId}`, { nome }),
    onSuccess: (_d, v) => aoMudar(v.leadId),
    onError: avisarErro,
  })
}

export function useMoverLead() {
  const qc = useQueryClient()
  const aoMudar = useAoMudarLead()
  return useMutation({
    mutationFn: ({ leadId, etapaId }: { leadId: string; etapaId: string; funilId?: string }) =>
      api.post(`/api/leads/${leadId}/mover`, { etapaId }),
    onMutate: ({ leadId, etapaId, funilId }: { leadId: string; etapaId: string; funilId?: string }) => {
      const antes = qc.getQueryData<LeadDetalhe | null>(['lead', leadId])
      qc.setQueryData<LeadDetalhe | null>(['lead', leadId], (l) =>
        l ? { ...l, etapa_id: etapaId, funil_id: funilId ?? l.funil_id } : l,
      )
      return { antes }
    },
    onError: (e, v, ctx) => {
      if (ctx?.antes !== undefined) qc.setQueryData(['lead', v.leadId], ctx.antes)
      avisarErro(e)
    },
    onSettled: (_d, _e, v) => aoMudar(v.leadId),
  })
}

export function useAplicarTag() {
  const qc = useQueryClient()
  const aoMudar = useAoMudarLead()
  return useMutation({
    mutationFn: ({ leadId, ...corpo }: { leadId: string } & ({ tagId: string } | { nome: string; cor: CorTag })) =>
      api.post(`/api/leads/${leadId}/tags`, corpo),
    onSuccess: (_d, v) => {
      aoMudar(v.leadId)
      void qc.invalidateQueries({ queryKey: ['tags'] })
    },
    onError: avisarErro,
  })
}

export function useRemoverTag() {
  const qc = useQueryClient()
  const aoMudar = useAoMudarLead()
  return useMutation({
    mutationFn: ({ leadId, tagId }: { leadId: string; tagId: string }) => api.delete(`/api/leads/${leadId}/tags/${tagId}`),
    onMutate: ({ leadId, tagId }) => {
      qc.setQueryData<LeadDetalhe | null>(['lead', leadId], (l) =>
        l ? { ...l, lead_tags: l.lead_tags.filter((t) => t.tag_id !== tagId) } : l,
      )
    },
    onError: avisarErro,
    onSettled: (_d, _e, v) => aoMudar(v.leadId),
  })
}

export function useAcessoConexao(conexaoId: string | undefined) {
  return useQuery({
    queryKey: ['usuario-conexoes', conexaoId],
    enabled: Boolean(conexaoId),
    queryFn: async () => {
      const { data, error } = await supabase.from('usuario_conexoes').select('usuario_id').eq('conexao_id', conexaoId!)
      if (error) throw error
      return data.map((d) => d.usuario_id)
    },
  })
}
