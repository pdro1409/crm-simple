import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError, avisarErro, api } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { MensagemReacao } from '@/lib/tipos'

/** As 6 reações rápidas, na ordem do WhatsApp. */
export const REACOES_RAPIDAS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const

export const chaveReacoes = (conversaId: string) => ['reacoes', conversaId] as const

/** Reações de uma mensagem: no máximo uma do lead e uma do CRM (`unique (mensagem_id, autor)`). */
export type ReacoesMensagem = { lead?: MensagemReacao; usuario?: MensagemReacao }

/** INSERT/UPDATE: substitui a do mesmo lado na mesma mensagem (e a mesma linha). */
export function aplicarReacao(lista: MensagemReacao[] | undefined, linha: MensagemReacao): MensagemReacao[] | undefined {
  if (!lista) return lista
  return [
    ...lista.filter((r) => r.id !== linha.id && !(r.mensagem_id === linha.mensagem_id && r.autor === linha.autor)),
    linha,
  ]
}

/** DELETE do Realtime: chega só o `id` da reação. Id desconhecido = ignora (devolve a mesma lista). */
export function removerReacao(lista: MensagemReacao[] | undefined, id: string | undefined): MensagemReacao[] | undefined {
  if (!lista || !id || !lista.some((r) => r.id === id)) return lista
  return lista.filter((r) => r.id !== id)
}

export function agruparReacoes(lista: MensagemReacao[]): Map<string, ReacoesMensagem> {
  const mapa = new Map<string, ReacoesMensagem>()
  for (const r of lista) {
    const atual = mapa.get(r.mensagem_id) ?? {}
    atual[r.autor] = r
    mapa.set(r.mensagem_id, atual)
  }
  return mapa
}

/** Reações da conversa, em dia pelo Realtime (INSERT/UPDATE filtrados; DELETE sem filtro, pelo id). */
export function useReacoes(conversaId: string) {
  const qc = useQueryClient()
  const chave = chaveReacoes(conversaId)
  const consulta = useQuery({
    queryKey: chave,
    // Em dia pelo Realtime enquanto a conversa está aberta; ao voltar para ela, busca de novo
    // (as reações feitas com ela fechada não passaram pelo Realtime).
    staleTime: Infinity,
    refetchOnMount: 'always',
    queryFn: async ({ signal }): Promise<MensagemReacao[]> => {
      const { data, error } = await supabase
        .from('mensagem_reacoes')
        .select('*')
        .eq('conversa_id', conversaId)
        .abortSignal(signal)
      if (error) throw error
      return data
    },
  })
  const ressincronizar = () => void qc.invalidateQueries({ queryKey: chave })
  useRealtime(
    'mensagem_reacoes',
    (p) => {
      if (p.eventType === 'INSERT' || p.eventType === 'UPDATE') {
        qc.setQueryData<MensagemReacao[]>(chave, (l) => aplicarReacao(l, p.new as MensagemReacao))
      }
    },
    { filtro: `conversa_id=eq.${conversaId}`, eventos: ['INSERT', 'UPDATE'], aoReconectar: ressincronizar },
  )
  useRealtime(
    'mensagem_reacoes',
    (p) => {
      if (p.eventType !== 'DELETE') return
      qc.setQueryData<MensagemReacao[]>(chave, (l) => removerReacao(l, (p.old as { id?: string }).id))
    },
    { eventos: ['DELETE'], aoReconectar: ressincronizar },
  )
  const dados = consulta.data
  return useMemo(() => agruparReacoes(dados ?? []), [dados])
}

/** Mensagem de erro da reação: 502 é falha da Evolution. */
export function avisarErroReacao(e: unknown) {
  if (e instanceof ApiError && e.status === 502) toast.error('Não foi possível reagir pelo WhatsApp.')
  else avisarErro(e)
}

/**
 * Reage (ou troca) com `emoji`; `''` remove. Otimista: a reação do CRM muda na hora e volta se falhar.
 */
export function useReagir(conversaId: string) {
  const qc = useQueryClient()
  const chave = chaveReacoes(conversaId)
  return useMutation({
    mutationFn: ({ mensagemId, emoji }: { mensagemId: string; emoji: string }) =>
      api.post<{ reacao: MensagemReacao | null }>(`/api/mensagens/${mensagemId}/reacao`, { emoji }),
    onMutate: ({ mensagemId, emoji }) => {
      const antes = qc.getQueryData<MensagemReacao[]>(chave)
      qc.setQueryData<MensagemReacao[]>(chave, (l) => {
        const sem = (l ?? []).filter((r) => !(r.mensagem_id === mensagemId && r.autor === 'usuario'))
        if (!emoji) return sem
        const agora = new Date().toISOString()
        const atual = (l ?? []).find((r) => r.mensagem_id === mensagemId && r.autor === 'usuario')
        return [
          ...sem,
          {
            id: atual?.id ?? `tmp-${mensagemId}`,
            conta_id: '',
            conversa_id: conversaId,
            mensagem_id: mensagemId,
            autor: 'usuario',
            usuario_id: null,
            emoji,
            criado_em: atual?.criado_em ?? agora,
            atualizado_em: agora,
          },
        ]
      })
      return { antes }
    },
    onSuccess: ({ reacao }, { mensagemId }) => {
      qc.setQueryData<MensagemReacao[]>(chave, (l) => {
        const sem = (l ?? []).filter((r) => !(r.mensagem_id === mensagemId && r.autor === 'usuario'))
        return reacao ? [...sem, reacao] : sem
      })
    },
    onError: (e, _v, ctx) => {
      if (ctx) qc.setQueryData(chave, ctx.antes)
      avisarErroReacao(e)
    },
  })
}
