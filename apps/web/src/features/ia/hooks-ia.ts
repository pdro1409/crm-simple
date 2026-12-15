import { useCallback, useMemo, useState } from 'react'
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { gravarDicaVista, lerDicaVista, type IaCaixa, type ModoMelhorar, type StatusIa } from './ia'

const CHAVE_STATUS = ['ia-status']

/** O que a API tem configurado e os usos do Melhorar (para o selo "Novo"). */
/** Opções da consulta (também usadas para adiantar a busca ao abrir uma conversa, ver `useAdiantarConversa`). */
export const consultaStatusIa = queryOptions({
  queryKey: CHAVE_STATUS,
  queryFn: () => api.get<StatusIa>('/api/ia'),
  staleTime: 5 * 60_000,
})

export function useStatusIa() {
  return useQuery(consultaStatusIa)
}

/**
 * Monta a prop `ia` da caixa de envio. `conversaId` liga o copiloto; sem ele (conversa ainda não criada), só o
 * Melhorar. Erro na consulta do status: os botões ficam como "IA não configurada".
 */
export function useIaCaixa(usuarioId: string | undefined, conversaId?: string): IaCaixa | undefined {
  const qc = useQueryClient()
  const status = useStatusIa()
  // Fechada nesta sessão ou já guardada para o usuário (sem usuário ainda: não mostra).
  const [fechadaAgora, setFechadaAgora] = useState(false)
  const dicaVista = fechadaAgora || !usuarioId || lerDicaVista(usuarioId)

  const aoVerDica = useCallback(() => {
    if (usuarioId) gravarDicaVista(usuarioId)
    setFechadaAgora(true)
  }, [usuarioId])

  const melhorar = useCallback(
    async (texto: string, modo: ModoMelhorar) => {
      const r = await api.post<{ texto: string }>('/api/ia/melhorar', { texto, modo })
      qc.setQueryData<StatusIa>(CHAVE_STATUS, (s) => (s ? { ...s, usosMelhorar: s.usosMelhorar + 1 } : s))
      return r.texto
    },
    [qc],
  )

  const sugerir = useCallback(
    async () => (await api.post<{ sugestoes: string[] }>(`/api/conversas/${conversaId}/sugestoes`)).sugestoes,
    [conversaId],
  )

  const dados = status.data
  return useMemo(() => {
    // Carregando: nada aparece (evita o botão piscar como desabilitado).
    if (status.isPending) return undefined
    return {
      configurada: Boolean(dados?.texto),
      usosMelhorar: dados?.usosMelhorar ?? 0,
      dicaVista,
      aoVerDica,
      melhorar,
      sugerir: conversaId ? sugerir : undefined,
    }
  }, [status.isPending, dados, dicaVista, aoVerDica, melhorar, sugerir, conversaId])
}
