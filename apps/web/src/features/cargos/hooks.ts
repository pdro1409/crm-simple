import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AlcanceFunis, AlcanceLeads } from '@/lib/alcance'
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
  /** Funis que o cargo vê. Administrador: sempre todos. */
  alcanceFunis: AlcanceFunis
  /** Leads da tela de Leads e do Funil. Administrador: sempre todos. */
  alcanceLeads: AlcanceLeads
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
export function useMapaCargosConta(): Map<string, CargoResumo & { nome: string; alcanceFunis?: AlcanceFunis }> {
  const { data } = useQuery({
    queryKey: CHAVE_CARGOS_CONTA,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('cargos')
        .select('id, nome, acesso_total, alcance_funis, cargo_permissoes(chave)')
      if (error) throw error
      return data
    },
  })
  return useMemo(
    () =>
      new Map(
        (data ?? []).map((c) => [
          c.id,
          {
            nome: c.nome,
            acessoTotal: c.acesso_total,
            alcanceFunis: c.alcance_funis as AlcanceFunis,
            chaves: c.cargo_permissoes.map((p) => p.chave),
          },
        ]),
      ),
    [data],
  )
}

/** Depois de mudar cargos: lista, contagens, membros e as minhas permissões (posso ter mudado o meu). */
export function useInvalidarCargos() {
  const qc = useQueryClient()
  return () => {
    for (const queryKey of [CHAVE_CARGOS, CHAVE_CARGOS_CONTA, ['membros-admin'], ['membros'], [CHAVE_EU], CHAVE_PERMISSOES, ['funis']]) {
      void qc.invalidateQueries({ queryKey })
    }
  }
}

export type CorpoCargo = { nome: string; chaves: Chave[]; alcanceFunis: AlcanceFunis; alcanceLeads: AlcanceLeads }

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

/** O que o cargo restringe, para a linha da lista (o padrão "todos" não aparece). */
export function resumoAlcance(c: Pick<Cargo, 'acessoTotal' | 'alcanceFunis' | 'alcanceLeads'>): string[] {
  if (c.acessoTotal) return []
  const partes: string[] = []
  if (c.alcanceFunis === 'proprios') partes.push('Só os seus funis')
  if (c.alcanceLeads === 'funis') partes.push('Leads dos seus funis')
  if (c.alcanceLeads === 'meus') partes.push('Só os seus leads')
  return partes
}
