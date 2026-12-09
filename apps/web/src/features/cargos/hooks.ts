import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import type { Chave } from '@/lib/permissoes'
import { supabase } from '@/lib/supabase'
import { CHAVE_EU } from '../auth/sessao'
import { CHAVE_PERMISSOES } from '../permissoes/hooks'
import type { CargoResumo } from '../permissoes/acoes'

/** Cargo como o admin vê (`GET /api/cargos`). */
export type Cargo = {
  id: string
  nome: string
  sistema: boolean
  acessoTotal: boolean
  chaves: Chave[]
  membros: number
  criadoEm: string
  atualizadoEm: string
}

const CHAVE_CARGOS = ['cargos'] as const
const CHAVE_CARGOS_CONTA = ['cargos-conta'] as const

/** Cargos da conta com chaves e contagem de usuários (só admin). Administrador primeiro. */
export function useCargos(ativo = true) {
  return useQuery({
    queryKey: CHAVE_CARGOS,
    enabled: ativo,
    queryFn: ({ signal }) => api.get<Cargo[]>('/api/cargos', signal),
  })
}

/**
 * Cargos lidos direto do banco (RLS: a própria conta), para qualquer membro: quem tem acesso total
 * e quem tem `mensagens.ver` (Conexões e Transferir).
 */
export function useMapaCargosConta(): Map<string, CargoResumo & { nome: string }> {
  const { data } = useQuery({
    queryKey: CHAVE_CARGOS_CONTA,
    queryFn: async () => {
      const { data, error } = await supabase.from('cargos').select('id, nome, acesso_total, cargo_permissoes(chave)')
      if (error) throw error
      return data
    },
  })
  return useMemo(
    () =>
      new Map(
        (data ?? []).map((c) => [
          c.id,
          { nome: c.nome, acessoTotal: c.acesso_total, chaves: c.cargo_permissoes.map((p) => p.chave) },
        ]),
      ),
    [data],
  )
}

/** Depois de mudar cargos: lista, contagens, membros e as minhas permissões (posso ter mudado o meu). */
export function useInvalidarCargos() {
  const qc = useQueryClient()
  return () => {
    for (const queryKey of [CHAVE_CARGOS, CHAVE_CARGOS_CONTA, ['membros-admin'], ['membros'], [CHAVE_EU], CHAVE_PERMISSOES]) {
      void qc.invalidateQueries({ queryKey })
    }
  }
}

export type CorpoCargo = { nome: string; chaves: Chave[] }

export function useSalvarCargo() {
  const invalidar = useInvalidarCargos()
  return useMutation({
    mutationFn: ({ id, ...corpo }: CorpoCargo & { id: string | null }) =>
      id ? api.patch<Cargo>(`/api/cargos/${id}`, corpo) : api.post<Cargo>('/api/cargos', corpo),
    onSuccess: invalidar,
  })
}

export function useDuplicarCargo() {
  const invalidar = useInvalidarCargos()
  return useMutation({
    mutationFn: (id: string) => api.post<Cargo>(`/api/cargos/${id}/duplicar`),
    onSuccess: invalidar,
  })
}

export function useExcluirCargo() {
  const invalidar = useInvalidarCargos()
  return useMutation({
    mutationFn: ({ id, substitutoId }: { id: string; substitutoId: string | null }) =>
      api.delete<{ membrosMovidos: number }>(`/api/cargos/${id}`, substitutoId ? { substitutoId } : {}),
    onSettled: invalidar,
  })
}

/** Cargo padrão do convite: Atendente se existir; senão nenhum (a pessoa escolhe; nunca o Administrador). */
export function cargoPadraoConvite(cargos: readonly Pick<Cargo, 'id' | 'nome' | 'sistema'>[]): string | null {
  return cargos.find((c) => !c.sistema && c.nome.trim().toLowerCase() === 'atendente')?.id ?? null
}
