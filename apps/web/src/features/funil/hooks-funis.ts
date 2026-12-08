import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, avisarErro } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import type { Etapa, EtapaTipo, Funil } from '@/lib/tipos'

export type FunilComEtapas = Funil & { etapas: Etapa[] }

export function useFunis() {
  return useQuery({
    queryKey: ['funis'],
    queryFn: async (): Promise<FunilComEtapas[]> => {
      const { data, error } = await supabase
        .from('funis')
        .select('*, etapas(*)')
        .order('criado_em')
        .order('posicao', { referencedTable: 'etapas' })
      if (error) throw error
      return data.map((f) => ({ ...f, etapas: [...f.etapas].sort((a, b) => a.posicao - b.posicao) }))
    },
  })
}

export function useMapaEtapas(): Map<string, Etapa & { funil: Funil }> {
  const { data } = useFunis()
  return useMemo(() => {
    const m = new Map<string, Etapa & { funil: Funil }>()
    for (const f of data ?? []) for (const e of f.etapas) m.set(e.id, { ...e, funil: f })
    return m
  }, [data])
}

function useAoMudarFunis() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['funis'] })
  }
}

export function useCriarFunil() {
  const aoMudar = useAoMudarFunis()
  return useMutation({
    mutationFn: (nome: string) => api.post<{ id?: string; funil?: { id: string } }>('/api/funis', { nome }),
    onSuccess: aoMudar,
    onError: avisarErro,
  })
}

export function useRenomearFunil() {
  const aoMudar = useAoMudarFunis()
  return useMutation({
    mutationFn: ({ id, nome }: { id: string; nome: string }) => api.patch(`/api/funis/${id}`, { nome }),
    onSuccess: aoMudar,
    onError: avisarErro,
  })
}

/** Sem toast de erro: o 409 (funil com leads ou entrada de conexão) aparece dentro da confirmação. */
export function useExcluirFunil() {
  const aoMudar = useAoMudarFunis()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/funis/${id}`),
    onSuccess: aoMudar,
  })
}

export function useCriarEtapa() {
  const aoMudar = useAoMudarFunis()
  return useMutation({
    mutationFn: ({ funilId, nome, tipo }: { funilId: string; nome: string; tipo: EtapaTipo }) =>
      api.post(`/api/funis/${funilId}/etapas`, { nome, tipo }),
    onSuccess: aoMudar,
    onError: avisarErro,
  })
}

export function useEditarEtapa() {
  const aoMudar = useAoMudarFunis()
  return useMutation({
    mutationFn: ({ id, ...corpo }: { id: string; nome?: string; tipo?: EtapaTipo }) => api.patch(`/api/etapas/${id}`, corpo),
    onSuccess: aoMudar,
    onError: (e) => {
      avisarErro(e)
      aoMudar()
    },
  })
}

export function useReordenarEtapas() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ funilId, etapaIds }: { funilId: string; etapaIds: string[] }) =>
      api.put(`/api/funis/${funilId}/etapas/ordem`, { etapaIds }),
    onMutate: async ({ funilId, etapaIds }) => {
      await qc.cancelQueries({ queryKey: ['funis'] })
      const antes = qc.getQueryData<FunilComEtapas[]>(['funis'])
      qc.setQueryData<FunilComEtapas[]>(['funis'], (fs) =>
        fs?.map((f) =>
          f.id !== funilId
            ? f
            : {
                ...f,
                etapas: etapaIds
                  .map((id, i) => {
                    const e = f.etapas.find((x) => x.id === id)
                    return e ? { ...e, posicao: i + 1 } : null
                  })
                  .filter((e): e is Etapa => e !== null),
              },
        ),
      )
      return { antes }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.antes) qc.setQueryData(['funis'], ctx.antes)
      avisarErro(e)
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['funis'] }),
  })
}

export function useExcluirEtapa() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, moverPara }: { id: string; moverPara?: string }) =>
      api.delete(`/api/etapas/${id}${moverPara ? `?moverPara=${encodeURIComponent(moverPara)}` : ''}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['funis'] })
      void qc.invalidateQueries({ queryKey: ['funil-leads'] })
    },
    onError: avisarErro,
  })
}

export async function contarLeadsNaEtapa(etapaId: string): Promise<number> {
  const { count, error } = await supabase.from('leads').select('id', { count: 'exact', head: true }).eq('etapa_id', etapaId)
  if (error) throw error
  return count ?? 0
}
