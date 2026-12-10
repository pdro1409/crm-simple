import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/tipos-db'

export type Produto = Database['public']['Tables']['produtos']['Row']

/** Catálogo inteiro da conta (ativos e arquivados), por nome. */
export const CHAVE_PRODUTOS = ['produtos'] as const

export function useProdutos() {
  return useQuery({
    queryKey: CHAVE_PRODUTOS,
    queryFn: async (): Promise<Produto[]> => {
      const { data, error } = await supabase.from('produtos').select('*').order('nome')
      if (error) throw error
      return data
    },
  })
}

/** Texto sem acento e em minúsculas, para a busca. */
export const normalizarBusca = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

/** Separa ativos e arquivados e aplica a busca pelo nome (ignora acento e maiúsculas). */
export function filtrarProdutos(produtos: readonly Produto[], busca: string) {
  const termo = normalizarBusca(busca)
  const casa = (p: Produto) => !termo || normalizarBusca(p.nome).includes(termo)
  const ativos = produtos.filter((p) => !p.arquivado_em)
  const arquivados = produtos.filter((p) => p.arquivado_em)
  return {
    ativos,
    arquivados,
    ativosFiltrados: ativos.filter(casa),
    arquivadosFiltrados: arquivados.filter(casa),
  }
}

function useInvalidarProdutos() {
  const qc = useQueryClient()
  return () => void qc.invalidateQueries({ queryKey: CHAVE_PRODUTOS })
}

/** Mudança de outra pessoa no catálogo recarrega a lista. */
export function useProdutosTempoReal(ativo = true) {
  const invalidar = useInvalidarProdutos()
  useRealtime('produtos', invalidar, { ativo, aoReconectar: invalidar })
}

/** `POST /api/produtos`. Sem toast: 409 `nome_repetido` aparece no formulário. */
export function useCriarProduto() {
  const invalidar = useInvalidarProdutos()
  return useMutation({
    mutationFn: (corpo: { nome: string; preco: number }) => api.post<Produto>('/api/produtos', corpo),
    onSuccess: invalidar,
  })
}

export type EdicaoProduto = { id: string; nome?: string; preco?: number; arquivado?: boolean }

/** `PATCH /api/produtos/:id`. Sem toast: quem chama decide onde mostrar o erro. */
export function useEditarProduto() {
  const invalidar = useInvalidarProdutos()
  return useMutation({
    mutationFn: ({ id, ...corpo }: EdicaoProduto) => api.patch<Produto>(`/api/produtos/${id}`, corpo),
    onSettled: invalidar,
  })
}

/** Arquivar e desarquivar, com toast de erro (ex.: 409 `nome_repetido` ao desarquivar). */
export function useArquivarProduto() {
  const invalidar = useInvalidarProdutos()
  return useMutation({
    mutationFn: ({ id, arquivado }: { id: string; arquivado: boolean }) => api.patch<Produto>(`/api/produtos/${id}`, { arquivado }),
    onSettled: invalidar,
    onError: avisarErro,
  })
}

/** `DELETE /api/produtos/:id`. Sem toast: 409 `produto_em_uso` aparece na confirmação, que oferece arquivar. */
export function useExcluirProduto() {
  const invalidar = useInvalidarProdutos()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/produtos/${id}`),
    onSuccess: invalidar,
  })
}
