import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { LeadAnotacao, LeadTelefone } from '@/lib/tipos'
import { documentoDaBusca } from '../mensagens/filtros'
import type { LeadDetalhe } from '../mensagens/hooks-lead'

/** Campos que a ficha manda para PATCH /api/leads/:id (ausente = não muda; null = apaga). */
export type DadosLead = {
  nome?: string | null
  email?: string | null
  aniversario?: { dia: number; mes: number; ano: number | null } | null
  documento?: string | null
  empresa?: string | null
  cep?: string | null
  logradouro?: string | null
  numero?: string | null
  complemento?: string | null
  bairro?: string | null
  cidade?: string | null
  uf?: string | null
}

function useAoMudarFicha() {
  const qc = useQueryClient()
  return (leadId: string) => {
    void qc.invalidateQueries({ queryKey: ['movimentos', leadId] })
    void qc.invalidateQueries({ queryKey: ['conversas'] })
    void qc.invalidateQueries({ queryKey: ['conversa'] })
    void qc.invalidateQueries({ queryKey: ['leads'] })
    void qc.invalidateQueries({ queryKey: ['funil-leads'] })
  }
}

/** PATCH parcial do lead. Sem toast: o erro aparece no próprio campo. */
export function useAtualizarLead() {
  const qc = useQueryClient()
  const aoMudar = useAoMudarFicha()
  return useMutation({
    mutationFn: ({ leadId, dados }: { leadId: string; dados: DadosLead }) =>
      api.patch<Partial<LeadDetalhe>>(`/api/leads/${leadId}`, dados),
    onSuccess: (novo, { leadId, dados }) => {
      // O documento mudou: a busca por documento em cache pode ter ficado velha.
      if (dados.documento !== undefined) qc.removeQueries({ queryKey: ['busca-documento'] })
      qc.setQueryData<LeadDetalhe | null>(['lead', leadId], (l) => (l ? { ...l, ...novo, lead_tags: l.lead_tags } : l))
      void qc.invalidateQueries({ queryKey: ['lead', leadId] })
      aoMudar(leadId)
    },
  })
}

/** Atendente principal do lead (PATCH /api/leads/:id/responsavel; `null` = sem atendente principal). */
export function useDefinirAtendentePrincipal() {
  const qc = useQueryClient()
  const aoMudar = useAoMudarFicha()
  return useMutation({
    mutationFn: ({ leadId, usuarioId }: { leadId: string; usuarioId: string | null }) =>
      api.patch<Partial<LeadDetalhe>>(`/api/leads/${leadId}/responsavel`, { usuarioId }),
    onMutate: ({ leadId, usuarioId }) => {
      const antes = qc.getQueryData<LeadDetalhe | null>(['lead', leadId])
      qc.setQueryData<LeadDetalhe | null>(['lead', leadId], (l) => (l ? { ...l, responsavel_id: usuarioId } : l))
      return { antes }
    },
    onError: (erro, { leadId }, ctx) => {
      if (ctx) qc.setQueryData(['lead', leadId], ctx.antes)
      avisarErro(erro)
    },
    onSuccess: (_novo, { leadId }) => {
      void qc.invalidateQueries({ queryKey: ['lead', leadId] })
      aoMudar(leadId)
    },
  })
}

/** Busca o documento inteiro (registra "revelou o CPF" no histórico). */
export function useRevelarDocumento() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (leadId: string) => api.post<{ documento: string }>(`/api/leads/${leadId}/documento/revelar`),
    onSuccess: (_d, leadId) => void qc.invalidateQueries({ queryKey: ['movimentos', leadId] }),
  })
}

/** Lista que vem do Realtime: INSERT/UPDATE com filtro pelo lead; DELETE sem filtro (só chega o id). */
function useListaDoLead<T extends { id: string }>(tabela: 'lead_telefones' | 'lead_anotacoes', chave: string, leadId: string | undefined) {
  const qc = useQueryClient()
  const ativo = Boolean(leadId)
  const recarregar = () => void qc.invalidateQueries({ queryKey: [chave, leadId] })
  useRealtime(tabela, recarregar, {
    filtro: `lead_id=eq.${leadId}`,
    ativo,
    eventos: ['INSERT', 'UPDATE'],
    aoReconectar: recarregar,
  })
  useRealtime(
    tabela,
    (p) => {
      const id = (p.old as { id?: string }).id
      const atual = qc.getQueryData<T[]>([chave, leadId])
      if (id && atual?.some((i) => i.id === id)) {
        qc.setQueryData<T[]>([chave, leadId], (lista) => lista?.filter((i) => i.id !== id))
      }
    },
    { ativo, eventos: ['DELETE'] },
  )
}

export function useTelefonesLead(leadId: string | undefined) {
  useListaDoLead<LeadTelefone>('lead_telefones', 'lead-telefones', leadId)
  return useQuery({
    queryKey: ['lead-telefones', leadId],
    enabled: Boolean(leadId),
    queryFn: async (): Promise<LeadTelefone[]> => {
      const { data, error } = await supabase
        .from('lead_telefones')
        .select('*')
        .eq('lead_id', leadId!)
        .order('criado_em')
      if (error) throw error
      return data
    },
  })
}

/** Anotações da mais recente para a mais antiga. */
export function useAnotacoesLead(leadId: string | undefined) {
  useListaDoLead<LeadAnotacao>('lead_anotacoes', 'lead-anotacoes', leadId)
  return useQuery({
    queryKey: ['lead-anotacoes', leadId],
    enabled: Boolean(leadId),
    queryFn: async (): Promise<LeadAnotacao[]> => {
      const { data, error } = await supabase
        .from('lead_anotacoes')
        .select('*')
        .eq('lead_id', leadId!)
        .order('criado_em', { ascending: false })
      if (error) throw error
      return data
    },
  })
}

function useMutacaoLista<V extends { leadId: string }, R>(chave: string, fn: (v: V) => Promise<R>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSettled: (_d, _e, v) => {
      void qc.invalidateQueries({ queryKey: [chave, v.leadId] })
      void qc.invalidateQueries({ queryKey: ['movimentos', v.leadId] })
    },
  })
}

export function useSalvarTelefone() {
  return useMutacaoLista(
    'lead-telefones',
    ({ leadId, id, numero, rotulo }: { leadId: string; id?: string; numero: string; rotulo: string | null }) =>
      id
        ? api.patch<LeadTelefone>(`/api/leads/${leadId}/telefones/${id}`, { numero, rotulo })
        : api.post<LeadTelefone>(`/api/leads/${leadId}/telefones`, { numero, rotulo }),
  )
}

export function useRemoverTelefone() {
  return useMutacaoLista('lead-telefones', ({ leadId, id }: { leadId: string; id: string }) =>
    api.delete(`/api/leads/${leadId}/telefones/${id}`),
  )
}

export function useSalvarAnotacao() {
  return useMutacaoLista(
    'lead-anotacoes',
    ({ leadId, id, texto }: { leadId: string; id?: string; texto: string }) =>
      id
        ? api.patch<LeadAnotacao>(`/api/leads/${leadId}/anotacoes/${id}`, { texto })
        : api.post<LeadAnotacao>(`/api/leads/${leadId}/anotacoes`, { texto }),
  )
}

export function useApagarAnotacao() {
  return useMutacaoLista('lead-anotacoes', ({ leadId, id }: { leadId: string; id: string }) =>
    api.delete(`/api/leads/${leadId}/anotacoes/${id}`),
  )
}

/**
 * Id do lead (visível) com este CPF/CNPJ, pela API. Chamado dentro do queryFn das listas, que o Realtime
 * refaz a cada mudança: por isso o resultado fica em cache por termo durante a sessão (não fica velho nem
 * sai do cache sozinho). Cada chamada à API grava "buscou pelo CPF" no histórico e gasta o limite da busca;
 * assim o evento sai uma vez por termo digitado, não a cada refetch. Salvar um documento na ficha limpa o
 * cache (`useAtualizarLead`). Erro não fica em cache e vira null, para a busca por nome e telefone continuar.
 */
export async function leadIdPorDocumento(qc: QueryClient, busca: string): Promise<string | null> {
  const documento = documentoDaBusca(busca)
  if (!documento) return null
  try {
    return await qc.fetchQuery({
      queryKey: ['busca-documento', documento],
      staleTime: Infinity,
      gcTime: Infinity,
      queryFn: async () => (await api.post<{ leadId: string | null }>('/api/leads/busca-documento', { documento })).leadId,
    })
  } catch {
    return null
  }
}
