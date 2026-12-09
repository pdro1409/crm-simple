import { useContext, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { aoProibido, api, ApiError } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import { pode, type Chave } from '@/lib/permissoes'
import { CHAVE_PERMISSOES } from '../permissoes/hooks'
import { SessaoCtx } from './sessao-ctx'

export type CargoEu = { id: string; nome: string; acessoTotal: boolean }

/** `GET /api/eu`: o membro logado, o cargo e as chaves dele (acesso total recebe todas). */
export type Eu = { usuarioId: string; contaId: string; nome: string; cargo: CargoEu; permissoes: Chave[] }

export { pode }

export const CHAVE_EU = 'eu'

export function useSessao() {
  return useContext(SessaoCtx)
}

/** `null` = usuário logado sem conta vinculada (a API responde 403 ou 404): acesso ainda não liberado. */
export function useEu() {
  const { sessao } = useSessao()
  const usuarioId = sessao?.user.id
  return useQuery({
    queryKey: [CHAVE_EU, usuarioId],
    enabled: Boolean(usuarioId),
    staleTime: 5 * 60_000,
    // Cargo e permissões mudam por fora: reconsulta ao voltar para a janela (e pelo Realtime, em `useEuTempoReal`).
    refetchOnWindowFocus: 'always',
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

/**
 * Reconsulta `/api/eu` e `/api/eu/permissoes` quando o cargo pode ter mudado: Realtime no próprio cargo
 * (`salvar_cargo` sempre atualiza `cargos.atualizado_em`) e qualquer chamada da API que volte 403
 * (troca do próprio cargo; `membros` fica fora do Realtime). O foco da janela fica com o `refetchOnWindowFocus`.
 */
/** O que muda quando o cargo muda. Prefixos reais: `hooks-conversas`, `hooks-quadro` (PREFIXO_COLUNAS) e `leads/hooks`. */
const CHAVES_REVALIDAR: readonly (readonly string[])[] = [[CHAVE_EU], CHAVE_PERMISSOES, ['conversas'], ['funil-leads'], ['leads']]

export function useEuTempoReal(eu: Pick<Eu, 'cargo'>) {
  const qc = useQueryClient()
  // Além do próprio cargo, as listas que dependem dele (conversas visíveis, cards e leads).
  const revalidar = () => {
    for (const queryKey of CHAVES_REVALIDAR) void qc.invalidateQueries({ queryKey })
  }
  useRealtime('cargos', revalidar, { filtro: `id=eq.${eu.cargo.id}`, eventos: ['UPDATE'], aoReconectar: revalidar })
  useEffect(
    () =>
      aoProibido((caminho) => {
        // `/api/eu` com 403 já é "sem conta"; reconsultar aqui entraria em laço.
        if (caminho.startsWith('/api/eu')) return
        for (const queryKey of CHAVES_REVALIDAR) void qc.invalidateQueries({ queryKey })
      }),
    [qc],
  )
}

/** O cargo do usuário tem acesso total (Administrador). */
export function useEhAdmin() {
  const { data } = useEu()
  return data?.cargo.acessoTotal === true
}

/** O usuário logado tem a permissão (acesso total libera tudo). */
export function usePode(chave: Chave): boolean {
  const { data } = useEu()
  return pode(data, chave)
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
