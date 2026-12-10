import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import type { Membro } from '@/lib/tipos'
import type { CargoEu } from '../auth/sessao'

export function useMembros() {
  return useQuery({
    queryKey: ['membros'],
    queryFn: async () => {
      const { data, error } = await supabase.from('membros').select('*').order('nome')
      if (error) throw error
      return data
    },
  })
}

export function useMapaMembros(): Map<string, Membro> {
  const { data } = useMembros()
  return useMemo(() => new Map((data ?? []).map((m) => [m.usuario_id, m])), [data])
}

export function useConvidar() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (corpo: { email: string; nome: string; cargoId: string }) => api.post('/api/convites', corpo),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['membros-admin'] })
      void qc.invalidateQueries({ queryKey: ['membros'] })
      void qc.invalidateQueries({ queryKey: ['cargos'] })
    },
  })
}

export type StatusMembro = 'pendente' | 'ativo'

/** Membro visto pelo admin (`GET /api/membros`): inclui se o convite já foi aceito. */
export type MembroAdmin = {
  usuarioId: string
  nome: string
  email: string
  cargo: CargoEu
  status: StatusMembro
  criadoEm: string
}

export function useMembrosAdmin() {
  return useQuery({
    queryKey: ['membros-admin'],
    queryFn: ({ signal }) => api.get<MembroAdmin[]>('/api/membros', signal),
  })
}

/** Troca o cargo de um usuário. 409 `conta_sem_administrador`: tiraria o último Administrador. */
export function useTrocarCargo() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ usuarioId, cargoId }: { usuarioId: string; cargoId: string }) =>
      api.patch<{ usuarioId: string; cargo: CargoEu }>(`/api/membros/${usuarioId}`, { cargoId }),
    onSettled: () => {
      for (const queryKey of [['membros-admin'], ['membros'], ['cargos'], ['cargos-conta'], ['eu'], ['eu-permissoes']]) {
        void qc.invalidateQueries({ queryKey })
      }
    },
  })
}

export function useReenviarConvite() {
  return useMutation({
    mutationFn: (usuarioId: string) => api.post(`/api/convites/${usuarioId}/reenviar`),
  })
}

/** Quantos negócios estão no funil (bloqueia a exclusão). */
export function useNegociosNoFunil(funilId: string) {
  return useQuery({
    queryKey: ['funil-uso-negocios', funilId],
    queryFn: async () => {
      const { count, error } = await supabase.from('negocios').select('id', { count: 'exact', head: true }).eq('funil_id', funilId)
      if (error) throw error
      return count ?? 0
    },
  })
}

/* ---------- Pessoas neste funil (cargos com "Só os funis em que está") ---------- */

export const CHAVE_FUNIL_MEMBROS = ['funil-membros'] as const

export type FunilMembro = { funil_id: string; usuario_id: string }

/** Quem está em cada funil da conta (RLS: a própria conta). Fora do Realtime: recarrega depois de cada mudança feita aqui. */
export function useFunilMembros() {
  return useQuery({
    queryKey: CHAVE_FUNIL_MEMBROS,
    queryFn: async (): Promise<FunilMembro[]> => {
      const { data, error } = await supabase.from('funil_membros').select('funil_id, usuario_id')
      if (error) throw error
      return data
    },
  })
}

/** Adiciona ou remove uma pessoa de um funil (`funis.gerenciar`). Otimista na lista. */
export function useAlterarPessoaFunil() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ funilId, usuarioId, incluir }: { funilId: string; usuarioId: string; incluir: boolean }) =>
      incluir
        ? api.post(`/api/funis/${funilId}/membros`, { usuarioId })
        : api.delete(`/api/funis/${funilId}/membros/${usuarioId}`),
    onMutate: async ({ funilId, usuarioId, incluir }) => {
      await qc.cancelQueries({ queryKey: CHAVE_FUNIL_MEMBROS })
      const antes = qc.getQueryData<FunilMembro[]>(CHAVE_FUNIL_MEMBROS)
      qc.setQueryData<FunilMembro[]>(CHAVE_FUNIL_MEMBROS, (lista = []) => {
        const sem = lista.filter((m) => !(m.funil_id === funilId && m.usuario_id === usuarioId))
        return incluir ? [...sem, { funil_id: funilId, usuario_id: usuarioId }] : sem
      })
      return { antes }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.antes) qc.setQueryData(CHAVE_FUNIL_MEMBROS, ctx.antes)
    },
    onSettled: () => {
      for (const queryKey of [CHAVE_FUNIL_MEMBROS, ['eu'], ['funis']]) void qc.invalidateQueries({ queryKey })
    },
  })
}
