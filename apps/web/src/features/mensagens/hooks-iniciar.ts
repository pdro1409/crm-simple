import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { api, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import { enviarMensagem, garantirCacheMensagens, type EnvioVars } from './hooks-mensagens'

export type ConversaDoLeadResumo = { id: string; conexao_id: string }

/** Conversas do lead que o usuário vê (a RLS filtra), uma por número. */
export function useConversasDoLead(leadId: string | undefined) {
  const qc = useQueryClient()
  const chave = ['conversas-lead', leadId]
  const consulta = useQuery({
    queryKey: chave,
    enabled: Boolean(leadId),
    queryFn: async (): Promise<ConversaDoLeadResumo[]> => {
      const { data, error } = await supabase.from('conversas').select('id, conexao_id').eq('lead_id', leadId!)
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
