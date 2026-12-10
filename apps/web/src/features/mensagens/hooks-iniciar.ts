import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { api, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import { enviarMensagem, garantirCacheMensagens, type EnvioVars } from './hooks-mensagens'

export type ConversaDoLeadResumo = { id: string; conexao_id: string; ultima_mensagem_em: string | null }

/** Conversas do lead que o usuário vê (a RLS filtra), uma por número; a mais recente primeiro. */
export function useConversasDoLead(leadId: string | undefined) {
  const qc = useQueryClient()
  const chave = ['conversas-lead', leadId]
  const consulta = useQuery({
    queryKey: chave,
    enabled: Boolean(leadId),
    queryFn: async (): Promise<ConversaDoLeadResumo[]> => {
      const { data, error } = await supabase
        .from('conversas')
        .select('id, conexao_id, ultima_mensagem_em')
        .eq('lead_id', leadId!)
        .order('ultima_mensagem_em', { ascending: false, nullsFirst: false })
        .order('id')
      if (error) throw error
      return data
    },
  })
  useRealtime('conversas', () => void qc.invalidateQueries({ queryKey: chave }), {
    filtro: `lead_id=eq.${leadId}`,
    ativo: Boolean(leadId),
    eventos: ['INSERT', 'UPDATE'],
  })
  return consulta
}

export type RespostaIniciar = { conversaId: string; criada: boolean }

/**
 * Primeira mensagem por um número sem conversa: cria (ou acha) a conversa e, só depois, manda a mensagem
 * nela pelo mesmo envio otimista do chat. Se a criação falhar, a promessa de `mutateAsync` rejeita (a caixa
 * devolve o texto) e aparece um toast. Se o envio falhar, a mensagem fica na conversa nova como "falhou",
 * com "Tentar de novo".
 */
export function useIniciarConversa(leadId: string) {
  const qc = useQueryClient()
  const navegar = useNavigate()
  return useMutation({
    mutationFn: async ({ conexaoId }: { conexaoId: string; envio: EnvioVars }) => {
      const { conversaId } = await api.post<RespostaIniciar>(`/api/leads/${leadId}/conversas`, { conexaoId })
      await garantirCacheMensagens(qc, conversaId)
      return conversaId
    },
    onSuccess: (conversaId, { envio }) => {
      enviarMensagem(qc, conversaId, envio)
      void qc.invalidateQueries({ queryKey: ['conversas'] })
      void qc.invalidateQueries({ queryKey: ['conversas-lead', leadId] })
      void navegar(`/mensagens/${conversaId}`)
    },
    onError: avisarErro,
  })
}

export const MSG_CONTATO_SEM_LEAD = 'Este número ainda não é um lead. Ele entra no CRM quando mandar a primeira mensagem.'

/**
 * "Abrir conversa" do cartão de contato: o lead com aquele número (a RLS mostra só os que o usuário vê) e a conversa
 * dele, de preferência pelo número atual; sem conversa, inicia pelo fluxo de sempre (POST /api/leads/:id/conversas,
 * que confere `conversas.iniciar` e o número). Número que ainda não é lead: aviso (lead só nasce pela mensagem dele).
 */
export function useAbrirConversaContato(conexaoIdAtual: string) {
  const qc = useQueryClient()
  const navegar = useNavigate()
  return useMutation({
    mutationFn: async ({ numero }: { numero: string }): Promise<string> => {
      const { data: lead, error } = await supabase.from('leads').select('id').eq('telefone', numero).maybeSingle()
      if (error) throw error
      if (!lead) throw new Error(MSG_CONTATO_SEM_LEAD)
      const { data: conversas, error: erroConversas } = await supabase
        .from('conversas')
        .select('id, conexao_id')
        .eq('lead_id', lead.id)
      if (erroConversas) throw erroConversas
      const existente = conversas.find((c) => c.conexao_id === conexaoIdAtual) ?? conversas[0]
      if (existente) return existente.id
      const { conversaId } = await api.post<RespostaIniciar>(`/api/leads/${lead.id}/conversas`, { conexaoId: conexaoIdAtual })
      void qc.invalidateQueries({ queryKey: ['conversas'] })
      return conversaId
    },
    onSuccess: (conversaId) => void navegar(`/mensagens/${conversaId}`),
    onError: avisarErro,
  })
}
