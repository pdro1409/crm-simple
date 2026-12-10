import { useEffect, useMemo, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { funisNoAlcance } from '@/lib/alcance'
import { api, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Etapa, EtapaTipo, Funil, FunilGrupo } from '@/lib/tipos'
import { useAlcance } from '../auth/sessao'
import type { CorEtapa } from './cores-etapa'

export type FunilComEtapas = Funil & { etapas: Etapa[] }
export type GrupoFunil = FunilGrupo

export const CHAVE_FUNIS = ['funis'] as const
export const CHAVE_GRUPOS_FUNIL = ['funil-grupos'] as const

/** Funis da conta na ordem da barra de pipelines (`posicao`), com as etapas na ordem do funil. */
export function useFunis() {
  return useQuery({
    queryKey: CHAVE_FUNIS,
    queryFn: async (): Promise<FunilComEtapas[]> => {
      const { data, error } = await supabase
        .from('funis')
        .select('*, etapas(*)')
        .order('posicao')
        .order('criado_em')
        .order('posicao', { referencedTable: 'etapas' })
      if (error) throw error
      return data.map((f) => ({ ...f, etapas: [...f.etapas].sort((a, b) => a.posicao - b.posicao) }))
    },
  })
}

/**
 * Funis do alcance do cargo (seletor do Funil, filtros, ficha). A RLS também deixa ler o funil de um lead cuja
 * conversa a pessoa vê (chip de etapa); esse não entra aqui. `extra`: um funil que fica mesmo fora do alcance
 * (o do lead aberto na ficha).
 */
export function useFunisDoAlcance(extra?: string | null) {
  const funis = useFunis()
  const alcance = useAlcance()
  const data = useMemo(
    () => (funis.data ? funisNoAlcance(funis.data, alcance, extra) : undefined),
    [funis.data, alcance, extra],
  )
  return { ...funis, data } as typeof funis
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

export type EdicaoFunil = { id: string; nome?: string; descricao?: string | null; grupoId?: string | null }

/** `PATCH /api/funis/:id`: nome, descrição (null limpa) e grupo (null = sem grupo). Otimista no cache. */
export function useEditarFunil() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...corpo }: EdicaoFunil) => api.patch<Funil>(`/api/funis/${id}`, corpo),
    onMutate: async ({ id, nome, descricao, grupoId }) => {
      await qc.cancelQueries({ queryKey: CHAVE_FUNIS })
      const antes = qc.getQueryData<FunilComEtapas[]>(CHAVE_FUNIS)
      qc.setQueryData<FunilComEtapas[]>(CHAVE_FUNIS, (fs) =>
        fs?.map((f) =>
          f.id !== id
            ? f
            : {
                ...f,
                ...(nome !== undefined ? { nome } : {}),
                ...(descricao !== undefined ? { descricao } : {}),
                ...(grupoId !== undefined ? { grupo_id: grupoId } : {}),
              },
        ),
      )
      return { antes }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.antes) qc.setQueryData(CHAVE_FUNIS, ctx.antes)
      avisarErro(e)
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: CHAVE_FUNIS }),
  })
}

/** Nome mantido para quem só renomeia. */
export const useRenomearFunil = useEditarFunil

/** `POST /api/funis/:id/duplicar`: cópia com as mesmas etapas, sem leads; vai para o fim da barra. */
export function useDuplicarFunil() {
  const aoMudar = useAoMudarFunis()
  return useMutation({
    mutationFn: ({ id, nome }: { id: string; nome: string }) => api.post<FunilComEtapas>(`/api/funis/${id}/duplicar`, { nome }),
    onSuccess: aoMudar,
    onError: avisarErro,
  })
}

/** Põe os funis na ordem de `ids` (posição 1..n); quem não está na lista vai para o fim, na ordem atual. */
export function ordenarFunis<F extends { id: string; posicao: number }>(funis: F[], ids: string[]): F[] {
  const indice = new Map(ids.map((id, i) => [id, i]))
  return [...funis]
    .sort((a, b) => (indice.get(a.id) ?? ids.length + a.posicao) - (indice.get(b.id) ?? ids.length + b.posicao))
    .map((f, i) => ({ ...f, posicao: i + 1 }))
}

/** `PUT /api/funis/ordem` com todos os funis da conta. Otimista. */
export function useReordenarFunis() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (funilIds: string[]) => api.put('/api/funis/ordem', { funilIds }),
    onMutate: async (funilIds) => {
      await qc.cancelQueries({ queryKey: CHAVE_FUNIS })
      const antes = qc.getQueryData<FunilComEtapas[]>(CHAVE_FUNIS)
      qc.setQueryData<FunilComEtapas[]>(CHAVE_FUNIS, (fs) => (fs ? ordenarFunis(fs, funilIds) : fs))
      return { antes }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.antes) qc.setQueryData(CHAVE_FUNIS, ctx.antes)
      avisarErro(e)
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: CHAVE_FUNIS }),
  })
}

/* ---------- Grupos da barra de pipelines ---------- */

export function useGruposFunil() {
  return useQuery({
    queryKey: CHAVE_GRUPOS_FUNIL,
    queryFn: async (): Promise<GrupoFunil[]> => {
      const { data, error } = await supabase.from('funil_grupos').select('*').order('posicao').order('criado_em')
      if (error) throw error
      return data
    },
  })
}

function useAoMudarGrupos() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: CHAVE_GRUPOS_FUNIL })
    void qc.invalidateQueries({ queryKey: CHAVE_FUNIS })
  }
}

/** Sem toast de erro: o 409 (nome repetido) aparece no próprio formulário. */
export function useCriarGrupoFunil() {
  const aoMudar = useAoMudarGrupos()
  return useMutation({
    mutationFn: (nome: string) => api.post<GrupoFunil>('/api/funil-grupos', { nome }),
    onSuccess: aoMudar,
  })
}

/** Sem toast de erro: o 409 (nome repetido) aparece no próprio formulário. */
export function useRenomearGrupoFunil() {
  const aoMudar = useAoMudarGrupos()
  return useMutation({
    mutationFn: ({ id, nome }: { id: string; nome: string }) => api.patch<GrupoFunil>(`/api/funil-grupos/${id}`, { nome }),
    onSuccess: aoMudar,
  })
}

/** Os funis do grupo voltam para "Sem grupo". */
export function useExcluirGrupoFunil() {
  const aoMudar = useAoMudarGrupos()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/funil-grupos/${id}`),
    onSuccess: aoMudar,
    onError: avisarErro,
  })
}

export function useReordenarGruposFunil() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (grupoIds: string[]) => api.put('/api/funil-grupos/ordem', { grupoIds }),
    onMutate: async (grupoIds) => {
      await qc.cancelQueries({ queryKey: CHAVE_GRUPOS_FUNIL })
      const antes = qc.getQueryData<GrupoFunil[]>(CHAVE_GRUPOS_FUNIL)
      qc.setQueryData<GrupoFunil[]>(CHAVE_GRUPOS_FUNIL, (gs) => (gs ? ordenarFunis(gs, grupoIds) : gs))
      return { antes }
    },
    onError: (e, _v, ctx) => {
      if (ctx?.antes) qc.setQueryData(CHAVE_GRUPOS_FUNIL, ctx.antes)
      avisarErro(e)
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: CHAVE_GRUPOS_FUNIL }),
  })
}

/**
 * Funis, etapas e grupos acompanham o que outra pessoa muda (Realtime; RLS vale). Rajadas viram uma
 * releitura só. DELETE chega só com o id (e pode ser de outra conta): ignora id que não está no cache.
 */
export function useFunisTempoReal(ativo = true) {
  const qc = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const invalidar = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      void qc.invalidateQueries({ queryKey: CHAVE_FUNIS })
      void qc.invalidateQueries({ queryKey: CHAVE_GRUPOS_FUNIL })
    }, 300)
  }
  const conhecido = (id: unknown) => {
    const funis = qc.getQueryData<FunilComEtapas[]>(CHAVE_FUNIS) ?? []
    const grupos = qc.getQueryData<GrupoFunil[]>(CHAVE_GRUPOS_FUNIL) ?? []
    return (
      funis.some((f) => f.id === id || f.etapas.some((e) => e.id === id)) || grupos.some((g) => g.id === id)
    )
  }
  const aoMudar = (p: { eventType: string; old: Record<string, unknown> }) => {
    if (p.eventType === 'DELETE' && !conhecido(p.old?.id)) return
    invalidar()
  }
  const opcoes = { ativo, aoReconectar: invalidar }
  useRealtime('funis', aoMudar, opcoes)
  useRealtime('etapas', aoMudar, opcoes)
  useRealtime('funil_grupos', aoMudar, opcoes)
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
    mutationFn: ({ funilId, ...corpo }: { funilId: string; nome: string; tipo: EtapaTipo; cor?: CorEtapa }) =>
      api.post(`/api/funis/${funilId}/etapas`, corpo),
    onSuccess: aoMudar,
    onError: avisarErro,
  })
}

export function useEditarEtapa() {
  const aoMudar = useAoMudarFunis()
  return useMutation({
    mutationFn: ({ id, ...corpo }: { id: string; nome?: string; tipo?: EtapaTipo; cor?: CorEtapa }) =>
      api.patch(`/api/etapas/${id}`, corpo),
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
      void qc.invalidateQueries({ queryKey: ['funil-somas'] })
    },
    onError: avisarErro,
  })
}

/** Negócios na etapa (excluir a etapa pede para onde movê-los). */
export async function contarNegociosNaEtapa(etapaId: string): Promise<number> {
  const { count, error } = await supabase.from('negocios').select('id', { count: 'exact', head: true }).eq('etapa_id', etapaId)
  if (error) throw error
  return count ?? 0
}
