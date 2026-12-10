import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/tipos-db'
import { invalidarNegocios, type NegocioDetalhe } from './hooks'

type T = Database['public']['Tables']

/** Item com o nome do produto (o produto pode estar arquivado: continua aparecendo). */
export type ItemNegocio = Pick<T['negocio_itens']['Row'], 'id' | 'negocio_id' | 'produto_id' | 'quantidade' | 'preco' | 'criado_em'> & {
  produto: { id: string; nome: string; arquivado_em: string | null } | null
}

export type AtividadeNegocio = T['negocio_atividades']['Row']

export type ValorCampo = Pick<T['negocio_campo_valores']['Row'], 'campo_id' | 'valor'>

/* Chaves: começam com "negocio-" e levam o id na 2ª posição (o Realtime de `tempo-real-card.ts` invalida por elas). */
export const chaveItens = (negocioId: string) => ['negocio-itens', negocioId] as const
export const chaveAtividades = (negocioId: string) => ['negocio-atividades', negocioId] as const
export const chaveValoresCampos = (negocioId: string) => ['negocio-campos', negocioId] as const

/* ---------- Leitura ---------- */

export function useItensNegocio(negocioId: string, ativo = true) {
  return useQuery({
    queryKey: chaveItens(negocioId),
    enabled: ativo,
    queryFn: async (): Promise<ItemNegocio[]> => {
      const { data, error } = await supabase
        .from('negocio_itens')
        .select('id, negocio_id, produto_id, quantidade, preco, criado_em, produto:produtos(id, nome, arquivado_em)')
        .eq('negocio_id', negocioId)
        .order('criado_em')
      if (error) throw error
      return data as unknown as ItemNegocio[]
    },
  })
}

export function useAtividadesNegocio(negocioId: string, ativo = true) {
  return useQuery({
    queryKey: chaveAtividades(negocioId),
    enabled: ativo,
    queryFn: async (): Promise<AtividadeNegocio[]> => {
      const { data, error } = await supabase
        .from('negocio_atividades')
        .select('*')
        .eq('negocio_id', negocioId)
        .order('vence_em')
      if (error) throw error
      return data
    },
  })
}

export function useValoresCampos(negocioId: string, ativo = true) {
  return useQuery({
    queryKey: chaveValoresCampos(negocioId),
    enabled: ativo,
    queryFn: async (): Promise<ValorCampo[]> => {
      const { data, error } = await supabase
        .from('negocio_campo_valores')
        .select('campo_id, valor')
        .eq('negocio_id', negocioId)
      if (error) throw error
      return data
    },
  })
}

/* ---------- Escrita (API) ---------- */

/** O quadro, o painel e as listas do negócio. */
function invalidarCard(qc: QueryClient, negocioId: string) {
  invalidarNegocios(qc)
  void qc.invalidateQueries({ queryKey: chaveItens(negocioId) })
  void qc.invalidateQueries({ queryKey: chaveAtividades(negocioId) })
  void qc.invalidateQueries({ queryKey: chaveValoresCampos(negocioId) })
}

export type NovoItem = { negocioId: string; produtoId: string; quantidade?: number; preco?: number }

export function useAdicionarItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ negocioId, ...corpo }: NovoItem) => api.post(`/api/negocios/${negocioId}/itens`, corpo),
    onSettled: (_r, _e, v) => invalidarCard(qc, v.negocioId),
  })
}

export function useEditarItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, quantidade, preco }: { id: string; negocioId: string; quantidade?: number; preco?: number }) =>
      api.patch(`/api/negocio-itens/${id}`, { quantidade, preco }),
    onSettled: (_r, _e, v) => invalidarCard(qc, v.negocioId),
  })
}

export function useRemoverItem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id }: { id: string; negocioId: string }) => api.delete(`/api/negocio-itens/${id}`),
    onSettled: (_r, _e, v) => invalidarCard(qc, v.negocioId),
  })
}

/** `POST /api/negocios/:id/usar-soma`: volta o valor para a soma dos itens (409 `sem_itens` sem itens). */
export function useUsarSoma() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (negocioId: string) => api.post<{ valor: number }>(`/api/negocios/${negocioId}/usar-soma`),
    onSuccess: (r, negocioId) => {
      qc.setQueryData<NegocioDetalhe | null>(['negocio', negocioId], (n) =>
        n ? { ...n, valor: r.valor, valor_manual: false } : n,
      )
    },
    onSettled: (_r, _e, negocioId) => invalidarCard(qc, negocioId),
  })
}

export type NovaAtividade = { negocioId: string; titulo: string; venceEm: string; responsavelId?: string }

export function useCriarAtividade() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ negocioId, ...corpo }: NovaAtividade) =>
      api.post<AtividadeNegocio>(`/api/negocios/${negocioId}/atividades`, corpo),
    onSettled: (_r, _e, v) => invalidarCard(qc, v.negocioId),
  })
}

export type EdicaoAtividade = {
  id: string
  negocioId: string
  titulo?: string
  venceEm?: string
  responsavelId?: string | null
  feita?: boolean
}

/** Otimista no `feita` (a caixa marca na hora e volta se der erro). */
export function useEditarAtividade() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, negocioId: _n, ...corpo }: EdicaoAtividade) =>
      api.patch<AtividadeNegocio>(`/api/negocio-atividades/${id}`, corpo),
    onMutate: async (v) => {
      if (v.feita === undefined) return { antes: undefined }
      const chave = chaveAtividades(v.negocioId)
      await qc.cancelQueries({ queryKey: chave })
      const antes = qc.getQueryData<AtividadeNegocio[]>(chave)
      qc.setQueryData<AtividadeNegocio[]>(chave, (l) =>
        l?.map((a) => (a.id === v.id ? { ...a, feita_em: v.feita ? new Date().toISOString() : null } : a)),
      )
      return { antes }
    },
    onError: (_e, v, ctx) => {
      if (ctx?.antes) qc.setQueryData(chaveAtividades(v.negocioId), ctx.antes)
    },
    onSettled: (_r, _e, v) => invalidarCard(qc, v.negocioId),
  })
}

export function useApagarAtividade() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id }: { id: string; negocioId: string }) => api.delete(`/api/negocio-atividades/${id}`),
    onSettled: (_r, _e, v) => invalidarCard(qc, v.negocioId),
  })
}

/** `PUT /api/negocios/:id/campos/:campoId`; `null` apaga o valor. */
export function useSalvarCampo() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ negocioId, campoId, valor }: { negocioId: string; campoId: string; valor: string | number | boolean | null }) =>
      api.put(`/api/negocios/${negocioId}/campos/${campoId}`, { valor }),
    onSuccess: (_r, v) => {
      qc.setQueryData<ValorCampo[]>(chaveValoresCampos(v.negocioId), (l) => {
        if (!l) return l
        const sem = l.filter((x) => x.campo_id !== v.campoId)
        return v.valor === null ? sem : [...sem, { campo_id: v.campoId, valor: v.valor }]
      })
    },
    onSettled: (_r, _e, v) => invalidarCard(qc, v.negocioId),
  })
}
