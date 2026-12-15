import { useMemo } from 'react'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

export const CHAVE_PERMISSOES = ['eu-permissoes'] as const

/**
 * Permissões efetivas do usuário logado num número (`GET /api/eu/permissoes`): ter o número dá acesso,
 * e cada ação vem do cargo. Acesso total recebe todos os números com tudo liberado.
 */
export type PermissaoConexao = { conexaoId: string; verTodas: boolean; iniciarConversa: boolean; transferir: boolean }

/** Opções da consulta (também usadas para adiantar a busca ao abrir uma conversa, ver `useAdiantarConversa`). */
export const consultaPermissoes = queryOptions({
  queryKey: CHAVE_PERMISSOES,
  staleTime: 60_000,
  refetchOnWindowFocus: 'always',
  queryFn: ({ signal }) => api.get<PermissaoConexao[]>('/api/eu/permissoes', signal),
})

export function usePermissoes() {
  return useQuery(consultaPermissoes)
}

export function useMapaPermissoes(): Map<string, PermissaoConexao> {
  const { data } = usePermissoes()
  return useMemo(() => new Map((data ?? []).map((p) => [p.conexaoId, p])), [data])
}
