import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { MensagemAgendada, MensagemTipo } from '@/lib/tipos'

export const chaveAgendadas = (conversaId: string) => ['agendadas', conversaId] as const

/** Upsert da linha no cache (Realtime ou resposta da API); cancelada e enviada saem. */
export function aplicarAgendada(lista: MensagemAgendada[] | undefined, linha: MensagemAgendada): MensagemAgendada[] | undefined {
  if (!lista) return lista
  const sem = lista.filter((a) => a.id !== linha.id)
  if (linha.status === 'cancelada' || linha.status === 'enviada') return sem
  return [...sem, linha]
}

/** Agendadas da conversa ainda em jogo (pendente, enviando, falhou), em dia pelo Realtime. */
export function useAgendadas(conversaId: string) {
  const qc = useQueryClient()
  const chave = chaveAgendadas(conversaId)
  const consulta = useQuery({
    queryKey: chave,
    queryFn: async ({ signal }): Promise<MensagemAgendada[]> => {
      const { data, error } = await supabase
        .from('mensagens_agendadas')
        .select('*')
        .eq('conversa_id', conversaId)
        .in('status', ['pendente', 'enviando', 'falhou'])
        .order('agendada_para')
        .abortSignal(signal)
      if (error) throw error
      return data
    },
  })
  useRealtime(
    'mensagens_agendadas',
    (p) => {
      if (p.eventType === 'DELETE') {
        const id = (p.old as { id?: string }).id
        qc.setQueryData<MensagemAgendada[]>(chave, (l) => l?.filter((a) => a.id !== id))
        return
      }
      qc.setQueryData<MensagemAgendada[]>(chave, (l) => aplicarAgendada(l, p.new as MensagemAgendada))
    },
    {
      filtro: `conversa_id=eq.${conversaId}`,
      aoReconectar: () => void qc.invalidateQueries({ queryKey: chave }),
    },
  )
  return consulta
}

export type NovaAgendada = {
  texto: string
  quando: Date
  anexo?: { arquivo: File; tipo: 'imagem' | 'documento' | 'audio' | 'video' }
}

/**
 * Corpo do POST: JSON para texto; multipart (`arquivo`, `tipo`, `legenda`, `agendadaPara`) para mídia. A
 * assinatura segue a regra da conta na hora do envio (a API decide).
 */
export function corpoAgendada(v: NovaAgendada): unknown {
  const agendadaPara = v.quando.toISOString()
  if (!v.anexo) return { texto: v.texto, agendadaPara }
  const form = new FormData()
  form.append('arquivo', v.anexo.arquivo, v.anexo.arquivo.name)
  form.append('tipo', v.anexo.tipo)
  if (v.texto && v.anexo.tipo !== 'audio') form.append('legenda', v.texto)
  form.append('agendadaPara', agendadaPara)
  return form
}

function useAtualizarCache(conversaId: string) {
  const qc = useQueryClient()
  return (linha: MensagemAgendada) =>
    qc.setQueryData<MensagemAgendada[]>(chaveAgendadas(conversaId), (l) => aplicarAgendada(l ?? [], linha))
}

/** Erros ficam com quem chama (o dialog mostra inline). */
export function useCriarAgendada(conversaId: string) {
  const atualizar = useAtualizarCache(conversaId)
  return useMutation({
    mutationFn: (v: NovaAgendada) => api.post<MensagemAgendada>(`/api/conversas/${conversaId}/agendadas`, corpoAgendada(v)),
    onSuccess: atualizar,
  })
}

export type EdicaoAgendada = { id: string; texto?: string | null; quando?: Date }

export function useEditarAgendada(conversaId: string) {
  const atualizar = useAtualizarCache(conversaId)
  return useMutation({
    mutationFn: ({ id, texto, quando }: EdicaoAgendada) =>
      api.patch<MensagemAgendada>(`/api/agendadas/${id}`, {
        ...(texto !== undefined ? { texto } : {}),
        ...(quando ? { agendadaPara: quando.toISOString() } : {}),
      }),
    onSuccess: atualizar,
  })
}

export function useCancelarAgendada(conversaId: string) {
  const atualizar = useAtualizarCache(conversaId)
  return useMutation({
    mutationFn: (id: string) => api.delete<MensagemAgendada>(`/api/agendadas/${id}`),
    onSuccess: atualizar,
  })
}

export function useEnviarAgora(conversaId: string) {
  const atualizar = useAtualizarCache(conversaId)
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.post<{ agendada: MensagemAgendada }>(`/api/agendadas/${id}/enviar-agora`),
    onSuccess: (r) => {
      if (r?.agendada) atualizar(r.agendada)
      void qc.invalidateQueries({ queryKey: ['mensagens', conversaId] })
    },
  })
}

/** "Tentar de novo" de uma agendada que falhou: reenvia a mensagem criada por ela. */
export function useReenviarMensagemAgendada() {
  return useMutation({
    mutationFn: (mensagemId: string) => api.post(`/api/mensagens/${mensagemId}/reenviar`),
  })
}

export type AgendadaPendente = {
  id: string
  conversa_id: string
  texto: string | null
  tipo: MensagemTipo
  agendada_para: string
  conversa: { lead: { nome: string | null; telefone: string } }
}

/** Até quantas o popover mostra (as próximas). */
const LIMITE = 50
const CHAVE = ['agendadas-pendentes']

/** Agendadas pendentes de todas as conversas que o usuário vê (a RLS filtra), as próximas primeiro. */
export function useAgendadasPendentes(ativo: boolean) {
  const qc = useQueryClient()
  const consulta = useQuery({
    queryKey: CHAVE,
    enabled: ativo,
    queryFn: async ({ signal }): Promise<AgendadaPendente[]> => {
      const { data, error } = await supabase
        .from('mensagens_agendadas')
        .select('id, conversa_id, texto, tipo, agendada_para, conversa:conversas!inner(lead:leads!inner(nome, telefone))')
        .eq('status', 'pendente')
        .order('agendada_para')
        .limit(LIMITE)
        .abortSignal(signal)
      if (error) throw error
      return data as unknown as AgendadaPendente[]
    },
  })
  useRealtime('mensagens_agendadas', () => void qc.invalidateQueries({ queryKey: CHAVE }), { ativo })
  return consulta
}
