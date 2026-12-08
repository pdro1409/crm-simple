import { useContext } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import type { Papel } from '@/lib/tipos'
import { SessaoCtx } from './sessao-ctx'

export type Eu = { usuarioId: string; contaId: string; papel: Papel; nome: string }

export function useSessao() {
  return useContext(SessaoCtx)
}

/** `null` = usuário logado sem conta vinculada (a API responde 403 ou 404): acesso ainda não liberado. */
export function useEu() {
  const { sessao } = useSessao()
  const usuarioId = sessao?.user.id
  return useQuery({
    queryKey: ['eu', usuarioId],
    enabled: Boolean(usuarioId),
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      try {
        return await api.get<Eu>('/api/eu', signal)
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 403)) return null
        throw e
      }
    },
  })
}

/** Dados do membro logado (só use dentro de rotas protegidas). */
export function useEuObrigatorio(): Eu {
  const { data } = useEu()
  if (!data) throw new Error('useEuObrigatorio fora de rota protegida')
  return data
}

export function useEhAdmin() {
  const { data } = useEu()
  return data?.papel === 'admin'
}

/** Nome da empresa do usuário logado (RLS: só a própria conta). */
export function useNomeConta(ativo = true) {
  const { sessao } = useSessao()
  return useQuery({
    queryKey: ['conta-nome', sessao?.user.id],
    enabled: ativo && Boolean(sessao),
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from('contas').select('nome').maybeSingle()
      if (error) throw error
      return data?.nome ?? null
    },
  })
}

let saidaPedida = false

/** O último SIGNED_OUT veio de `sair()` (e não de sessão vencida). */
export function saidaFoiPedida(): boolean {
  const v = saidaPedida
  saidaPedida = false
  return v
}

export async function sair() {
  saidaPedida = true
  await supabase.auth.signOut()
}
