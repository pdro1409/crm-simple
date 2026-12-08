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
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['membros'] }),
  })
}
