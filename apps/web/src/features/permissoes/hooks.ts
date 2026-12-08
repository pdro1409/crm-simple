import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { PermissaoConexao } from './perfis'

export const CHAVE_PERMISSOES = ['eu-permissoes'] as const

/** Permissões do usuário logado por conexão. Admin recebe todas as conexões com tudo liberado. */
export function usePermissoes() {
  return useQuery({
    queryKey: CHAVE_PERMISSOES,
    staleTime: 60_000,
    queryFn: ({ signal }) => api.get<PermissaoConexao[]>('/api/eu/permissoes', signal),
  })
}

export function useMapaPermissoes(): Map<string, PermissaoConexao> {
  const { data } = usePermissoes()
  return useMemo(() => new Map((data ?? []).map((p) => [p.conexaoId, p])), [data])
}
