import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Conexao } from '@/lib/tipos'

const CHAVE = ['conexoes'] as const

export function useConexoes() {
  return useQuery({
    queryKey: CHAVE,
    queryFn: async () => {
      const { data, error } = await supabase.from('conexoes').select('*').order('criado_em')
      if (error) throw error
      return data
    },
  })
}

export function useMapaConexoes(): Map<string, Conexao> {
  const { data } = useConexoes()
  return useMemo(() => new Map((data ?? []).map((c) => [c.id, c])), [data])
}

/** Mantém `conexoes` em dia pelo Realtime (status muda via webhook). */
export function useConexoesTempoReal() {
  const qc = useQueryClient()
  useRealtime(
    'conexoes',
    (p) => {
      const atual = qc.getQueryData<Conexao[]>(CHAVE)
      if (p.eventType === 'UPDATE') {
        const nova = p.new as Conexao
        if (atual?.some((c) => c.id === nova.id)) {
          qc.setQueryData<Conexao[]>(CHAVE, (cs) => cs?.map((c) => (c.id === nova.id ? { ...c, ...nova } : c)))
        } else {
          void qc.invalidateQueries({ queryKey: CHAVE })
        }
      } else if (p.eventType === 'DELETE') {
        const id = (p.old as Partial<Conexao>).id
        if (id && atual?.some((c) => c.id === id)) {
          qc.setQueryData<Conexao[]>(CHAVE, (cs) => cs?.filter((c) => c.id !== id))
        }
      } else {
        void qc.invalidateQueries({ queryKey: CHAVE })
      }
    },
    { aoReconectar: () => void qc.invalidateQueries({ queryKey: CHAVE }) },
  )
}

export type NovaConexao = {
  nome: string
  evolutionUrl: string
  instancia: string
  token: string
  funilEntradaId: string
}

/** Corpo do PATCH: só o que mudou; token em branco mantém o atual. */
export function corpoEdicaoConexao(
  conexao: Pick<Conexao, 'nome' | 'funil_entrada_id' | 'evolution_url' | 'instancia'>,
  form: { nome: string; funilEntradaId: string; evolutionUrl: string; instancia: string; token: string },
): Partial<NovaConexao> {
  const corpo: Partial<NovaConexao> = {}
  const nome = form.nome.trim()
  const evolutionUrl = form.evolutionUrl.trim()
  const instancia = form.instancia.trim()
  if (nome !== conexao.nome) corpo.nome = nome
  if (form.funilEntradaId !== conexao.funil_entrada_id) corpo.funilEntradaId = form.funilEntradaId
  if (evolutionUrl !== conexao.evolution_url) corpo.evolutionUrl = evolutionUrl
  if (instancia !== conexao.instancia) corpo.instancia = instancia
  if (form.token) corpo.token = form.token
  return corpo
}

function useInvalidar() {
  const qc = useQueryClient()
  return () => void qc.invalidateQueries({ queryKey: CHAVE })
}

export function useCriarConexao() {
  const invalidar = useInvalidar()
  return useMutation({
    mutationFn: (corpo: NovaConexao) => api.post<{ id?: string }>('/api/conexoes', corpo),
    onSuccess: invalidar,
  })
}

export function useEditarConexao() {
  const invalidar = useInvalidar()
  return useMutation({
    mutationFn: ({ id, ...corpo }: { id: string } & Partial<NovaConexao>) => api.patch(`/api/conexoes/${id}`, corpo),
    onSuccess: invalidar,
  })
}

export function useExcluirConexao() {
  const invalidar = useInvalidar()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/conexoes/${id}`),
    onSuccess: invalidar,
  })
}

export function useDesconectar() {
  const invalidar = useInvalidar()
  return useMutation({
    mutationFn: (id: string) => api.post(`/api/conexoes/${id}/desconectar`),
    onSuccess: invalidar,
  })
}

export function useSincronizar() {
  const invalidar = useInvalidar()
  return useMutation({
    mutationFn: (id: string) => api.post(`/api/conexoes/${id}/sincronizar`),
    onSuccess: invalidar,
  })
}

export type RespostaQr = { qrBase64?: string | null; codigo?: string | null; pairingCode?: string | null; conectado?: boolean }

/** QR recarregado a cada 20s enquanto o dialog está aberto. */
export function useQr(conexaoId: string, ativo: boolean) {
  return useQuery({
    queryKey: ['conexao-qr', conexaoId],
    enabled: ativo,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: ativo ? 20_000 : false,
    queryFn: ({ signal }) => api.get<RespostaQr>(`/api/conexoes/${conexaoId}/qr`, signal),
  })
}

export function useUsuariosDaConexao(conexaoId: string, ativo: boolean) {
  return useQuery({
    queryKey: ['usuario-conexoes', conexaoId],
    enabled: ativo,
    queryFn: async () => {
      const { data, error } = await supabase.from('usuario_conexoes').select('usuario_id').eq('conexao_id', conexaoId)
      if (error) throw error
      return data.map((d) => d.usuario_id)
    },
  })
}

export function useSalvarUsuariosDaConexao() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ conexaoId, usuarioIds }: { conexaoId: string; usuarioIds: string[] }) =>
      api.put(`/api/conexoes/${conexaoId}/usuarios`, { usuarioIds }),
    onSuccess: (_d, v) => void qc.invalidateQueries({ queryKey: ['usuario-conexoes', v.conexaoId] }),
  })
}

/** Mostra só os 4 últimos caracteres do token. */
export function tokenMascarado(final4: string | null | undefined): string {
  return final4 ? `••••${final4}` : '—'
}
