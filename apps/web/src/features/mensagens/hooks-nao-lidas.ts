import { useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'

export const CHAVE_NAO_LIDAS = ['nao-lidas'] as const

/** Quantas conversas visíveis (RLS) têm mensagem não lida. */
export async function contarConversasNaoLidas(): Promise<number> {
  const { count, error } = await supabase.from('conversas').select('id', { count: 'exact', head: true }).gt('nao_lidas', 0)
  if (error) throw error
  return count ?? 0
}

/** Badge do item Mensagens: total de conversas com não lidas, atualizado pelo Realtime (com folga de 600 ms). */
export function useTotalNaoLidas() {
  const qc = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const consulta = useQuery({ queryKey: CHAVE_NAO_LIDAS, queryFn: contarConversasNaoLidas, staleTime: 60_000 })
  const recarregar = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void qc.invalidateQueries({ queryKey: CHAVE_NAO_LIDAS }), 600)
  }
  useRealtime('conversas', recarregar, { eventos: ['INSERT', 'UPDATE'], aoReconectar: recarregar })
  return consulta.data ?? 0
}
