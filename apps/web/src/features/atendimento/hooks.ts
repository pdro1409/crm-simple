import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Conversa } from '@/lib/tipos'
import { PREFIXO_COLUNAS } from '../funil/hooks-quadro'
import {
  conversaMudouNoServidor,
  invalidarListaConversas,
  type ConversaDetalhe,
} from '../mensagens/hooks-conversas'
import { CHAVE_NAO_LIDAS } from '../mensagens/hooks-nao-lidas'
import type { EventoConversa } from './eventos'

/** Quanto tempo o "Desfazer" do toast de finalização fica à mostra (o banco aceita até 60 s). */
export const DESFAZER_MS = 5000

type Situacao = Conversa['situacao']

export type RespostaFinalizar = { atendimento_id: string; numero: number; responsavel_anterior: string | null }
type RespostaAtendimento = { atendimento_id: string; numero: number }

/** Muda a conversa aberta no cache na hora (o Realtime confirma logo depois). */
function ajustarDetalhe(qc: QueryClient, conversaId: string, mudanca: Partial<ConversaDetalhe>) {
  qc.setQueryData<ConversaDetalhe | null>(['conversa', conversaId], (c) => (c ? { ...c, ...mudanca } : c))
}

function invalidarTudo(qc: QueryClient, conversaId: string) {
  void qc.invalidateQueries({ queryKey: ['conversa', conversaId] })
  invalidarListaConversas(qc)
  void qc.invalidateQueries({ queryKey: CHAVE_NAO_LIDAS })
}

/** Erro de transição: toast com a mensagem da API; 409/404 recarregam (outra pessoa mudou a conversa antes). */
function aoFalhar(qc: QueryClient, erro: unknown, conversaId: string) {
  avisarErro(erro)
  if (conversaMudouNoServidor(erro)) invalidarTudo(qc, conversaId)
}

/**
 * Desfaz a finalização: reabre o mesmo atendimento com o responsável anterior (o banco guarda quem era). Função
 * solta, e não mutation de componente: o toast pode sobreviver à tela que finalizou.
 */
export async function desfazerFinalizacao(qc: QueryClient, conversaId: string, atendimentoId: string): Promise<void> {
  try {
    const r = await api.post<RespostaAtendimento>(`/api/conversas/${conversaId}/desfazer-finalizacao`, {
      atendimento_id: atendimentoId,
    })
    ajustarDetalhe(qc, conversaId, { situacao: 'aberta' })
    invalidarTudo(qc, conversaId)
    toast.success(`Atendimento #${r.numero} reaberto`)
  } catch (e) {
    aoFalhar(qc, e, conversaId)
  }
}

/**
 * Finalizar: direto, sem diálogo. Toast "Atendimento #N finalizado" com "Desfazer" por 5 s. A conversa sai da aba
 * atual porque a lista recarrega.
 */
export function useFinalizar() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (conversaId: string) => api.post<RespostaFinalizar>(`/api/conversas/${conversaId}/finalizar`),
    onSuccess: (r, conversaId) => {
      ajustarDetalhe(qc, conversaId, { situacao: 'finalizada', responsavel_id: null, nao_lidas: 0, espera_ate: null })
      invalidarTudo(qc, conversaId)
      toast.success(`Atendimento #${r.numero} finalizado`, {
        duration: DESFAZER_MS,
        action: {
          label: 'Desfazer',
          onClick: () => void desfazerFinalizacao(qc, conversaId, r.atendimento_id),
        },
      })
    },
    onError: (e, conversaId) => aoFalhar(qc, e, conversaId),
  })
}

/** Em espera (ou troca do prazo). `ate` null = sem prazo. */
export function useColocarEmEspera() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ conversaId, ate }: { conversaId: string; ate: Date | null }) =>
      api.post(`/api/conversas/${conversaId}/espera`, { ate: ate ? ate.toISOString() : null }),
    onSuccess: (_r, v) => {
      ajustarDetalhe(qc, v.conversaId, { situacao: 'em_espera', espera_ate: v.ate ? v.ate.toISOString() : null })
      invalidarTudo(qc, v.conversaId)
      toast.success('Conversa em espera')
    },
    onError: (e, v) => aoFalhar(qc, e, v.conversaId),
  })
}

type AcaoSimples = 'retomar' | 'reabrir' | 'arquivar' | 'desarquivar'

const DEPOIS: Record<AcaoSimples, Situacao> = {
  retomar: 'aberta',
  reabrir: 'aberta',
  arquivar: 'arquivada',
  desarquivar: 'finalizada',
}

const SUCESSO: Record<AcaoSimples, (r: Partial<RespostaAtendimento> | null) => string> = {
  retomar: () => 'Atendimento retomado',
  reabrir: (r) => (r?.numero ? `Atendimento #${r.numero} iniciado` : 'Atendimento reaberto'),
  arquivar: () => 'Conversa arquivada',
  desarquivar: () => 'Conversa desarquivada',
}

/** Retomar, Reabrir, Arquivar e Desarquivar (POST sem corpo). */
export function useAcaoSituacao(acao: AcaoSimples) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (conversaId: string) => api.post<Partial<RespostaAtendimento> | null>(`/api/conversas/${conversaId}/${acao}`),
    onSuccess: (r, conversaId) => {
      const mudanca: Partial<ConversaDetalhe> = { situacao: DEPOIS[acao], espera_ate: null }
      if (acao === 'arquivar') Object.assign(mudanca, { nao_lidas: 0, responsavel_id: null })
      ajustarDetalhe(qc, conversaId, mudanca)
      invalidarTudo(qc, conversaId)
      toast.success(SUCESSO[acao](r))
    },
    onError: (e, conversaId) => aoFalhar(qc, e, conversaId),
  })
}

/** Teto de conversas por "Finalizar todas desta aba" (o mesmo da API). */
export const MAX_FINALIZAR_EM_MASSA = 1000

/** "Finalizar todas desta aba" (só admin). */
export function useFinalizarEmMassa() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (conversaIds: string[]) =>
      api.post<{ finalizadas: number }>('/api/conversas/finalizar-em-massa', { conversa_ids: conversaIds }),
    onSuccess: (r) => {
      invalidarListaConversas(qc)
      void qc.invalidateQueries({ queryKey: ['conversa'] })
      void qc.invalidateQueries({ queryKey: CHAVE_NAO_LIDAS })
      toast.success(r.finalizadas === 1 ? '1 atendimento finalizado' : `${r.finalizadas} atendimentos finalizados`)
    },
    onError: avisarErro,
  })
}

/**
 * Atendente pelo funil e pela tela de Leads: troca o responsável da conversa mais recente do lead (mesma regra de
 * Assumir e Transferir). Toasts com a mensagem da API.
 */
export function useAtendenteLead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ leadId, usuarioId }: { leadId: string; usuarioId: string; nomeLead: string; nomeAtendente: string }) =>
      api.post<{ conversa_id: string }>(`/api/leads/${leadId}/atendente`, { usuario_id: usuarioId }),
    onSuccess: (r, v) => {
      toast.success(`${v.nomeLead} agora com ${v.nomeAtendente}`)
      void qc.invalidateQueries({ queryKey: ['conversa', r.conversa_id] })
      void qc.invalidateQueries({ queryKey: ['conversas-lead', v.leadId] })
      invalidarListaConversas(qc)
      void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS] })
      void qc.invalidateQueries({ queryKey: ['leads'] })
    },
    onError: (e) => {
      avisarErro(e)
      if (e instanceof ApiError && e.status === 409) void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS] })
    },
  })
}

const COLUNAS_EVENTO = 'id, conversa_id, lead_id, tipo, usuario_id, dados, criado_em'
/** Eventos por conversa/lead que a tela carrega (os mais recentes). */
const LIMITE_EVENTOS = 300

/** Insere sem repetir e mantém a ordem por horário. */
export function juntarEvento(lista: EventoConversa[] | undefined, e: EventoConversa): EventoConversa[] | undefined {
  if (!lista || lista.some((x) => x.id === e.id)) return lista
  return [...lista, e].sort((a, b) => a.criado_em.localeCompare(b.criado_em))
}

/** Eventos de atendimento da conversa (avisos do chat), em dia pelo Realtime. */
export function useEventosConversa(conversaId: string) {
  const qc = useQueryClient()
  const chave = ['conversa-eventos', conversaId]
  const consulta = useQuery({
    queryKey: chave,
    queryFn: async ({ signal }): Promise<EventoConversa[]> => {
      const { data, error } = await supabase
        .from('conversa_eventos')
        .select(COLUNAS_EVENTO)
        .eq('conversa_id', conversaId)
        .order('criado_em', { ascending: false })
        .limit(LIMITE_EVENTOS)
        .abortSignal(signal)
      if (error) throw error
      return (data as EventoConversa[]).reverse()
    },
  })
  useRealtime(
    'conversa_eventos',
    (p) => qc.setQueryData<EventoConversa[]>(chave, (l) => juntarEvento(l, p.new as EventoConversa)),
    {
      filtro: `conversa_id=eq.${conversaId}`,
      eventos: ['INSERT'],
      aoReconectar: () => void qc.invalidateQueries({ queryKey: chave }),
    },
  )
  return consulta
}

export type EventoDoLead = EventoConversa & { conexao_id: string | null }

/** Eventos de atendimento de todas as conversas do lead (histórico da ficha), com a conexão de cada conversa. */
export function useEventosLead(leadId: string) {
  const qc = useQueryClient()
  const chave = ['lead-eventos-atendimento', leadId]
  const consulta = useQuery({
    queryKey: chave,
    queryFn: async ({ signal }): Promise<EventoDoLead[]> => {
      const { data, error } = await supabase
        .from('conversa_eventos')
        .select(`${COLUNAS_EVENTO}, conversa:conversas(conexao_id)`)
        .eq('lead_id', leadId)
        .order('criado_em', { ascending: false })
        .limit(LIMITE_EVENTOS)
        .abortSignal(signal)
      if (error) throw error
      type Linha = EventoConversa & { conversa: { conexao_id: string } | null }
      return (data as unknown as Linha[]).map(({ conversa, ...e }) => ({ ...e, conexao_id: conversa?.conexao_id ?? null }))
    },
  })
  useRealtime('conversa_eventos', () => void qc.invalidateQueries({ queryKey: chave }), {
    filtro: `lead_id=eq.${leadId}`,
    eventos: ['INSERT'],
  })
  return consulta
}
