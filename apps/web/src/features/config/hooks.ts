import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import type { Membro, Papel } from '@/lib/tipos'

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
    mutationFn: (corpo: { email: string; nome: string; papel: Papel }) => api.post('/api/convites', corpo),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['membros-admin'] })
      void qc.invalidateQueries({ queryKey: ['membros'] })
    },
  })
}

export type StatusMembro = 'pendente' | 'ativo'

/** Membro visto pelo admin (`GET /api/membros`): inclui se o convite já foi aceito. */
export type MembroAdmin = {
  usuarioId: string
  nome: string
  email: string
  papel: Papel
  status: StatusMembro
  criadoEm: string
}

export function useMembrosAdmin() {
  return useQuery({
    queryKey: ['membros-admin'],
    queryFn: ({ signal }) => api.get<MembroAdmin[]>('/api/membros', signal),
  })
}

export function useReenviarConvite() {
  return useMutation({
    mutationFn: (usuarioId: string) => api.post(`/api/convites/${usuarioId}/reenviar`),
  })
}

/** Quantos leads estão no funil (bloqueia a exclusão). */
export function useLeadsNoFunil(funilId: string) {
  return useQuery({
    queryKey: ['funil-uso-leads', funilId],
    queryFn: async () => {
      const { count, error } = await supabase.from('leads').select('id', { count: 'exact', head: true }).eq('funil_id', funilId)
      if (error) throw error
      return count ?? 0
    },
  })
}
