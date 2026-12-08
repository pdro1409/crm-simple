import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, avisarErro } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import type { CorTag, Tag } from '@/lib/tipos'

export function useTags() {
  return useQuery({
    queryKey: ['tags'],
    queryFn: async () => {
      const { data, error } = await supabase.from('tags').select('*').order('nome')
      if (error) throw error
      return data
    },
  })
}

export function useMapaTags(): Map<string, Tag> {
  const { data } = useTags()
  return useMemo(() => new Map((data ?? []).map((t) => [t.id, t])), [data])
}

function useInvalidarTags() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['tags'] })
  }
}

export function useEditarTag() {
  const invalidar = useInvalidarTags()
  return useMutation({
    mutationFn: ({ id, ...corpo }: { id: string; nome?: string; cor?: CorTag }) => api.patch(`/api/tags/${id}`, corpo),
    onSuccess: invalidar,
    onError: avisarErro,
  })
}

export function useExcluirTag() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/tags/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tags'] })
      void qc.invalidateQueries({ queryKey: ['lead'] })
      void qc.invalidateQueries({ queryKey: ['conversas'] })
      void qc.invalidateQueries({ queryKey: ['funil-leads'] })
    },
    onError: avisarErro,
  })
}
