import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Json } from '@/lib/tipos-db'
import { hashFigurinha } from './tipos-mensagem'

/** Quantas figurinhas distintas ficam em "Recentes". */
export const MAX_RECENTES_FIGURINHAS = 30
/** Mensagens lidas para montar os recentes (as repetidas somem na deduplicação). */
const LEITURA_RECENTES = 120

export type FigurinhaFavorita = { id: string; midia_path: string; criada_em: string }
export type FigurinhaRecente = { id: string; midia_path: string; chave: string }

const CHAVE_FAVORITAS = ['figurinhas-favoritas'] as const
const CHAVE_RECENTES = ['figurinhas-recentes'] as const

/** Favoritas da empresa (RLS: conta e `mensagens.ver`), ao vivo pelo Realtime. */
export function useFavoritasFigurinhas(ativo = true) {
  const qc = useQueryClient()
  useRealtime('figurinhas_favoritas', () => void qc.invalidateQueries({ queryKey: CHAVE_FAVORITAS }), { ativo })
  return useQuery({
    queryKey: CHAVE_FAVORITAS,
    enabled: ativo,
    staleTime: 60_000,
    queryFn: async (): Promise<FigurinhaFavorita[]> => {
      const { data, error } = await supabase
        .from('figurinhas_favoritas')
        .select('id, midia_path, criada_em')
        .order('criada_em', { ascending: false })
      if (error) throw error
      return data
    },
  })
}

/** Uma por figurinha (o mesmo conteúdo recebido várias vezes conta uma vez), da mais recente para a mais antiga. */
export function deduplicarRecentes(
  linhas: { id: string; midia_path: string | null; dados: Json | null }[],
  max = MAX_RECENTES_FIGURINHAS,
): FigurinhaRecente[] {
  const vistas = new Set<string>()
  const saida: FigurinhaRecente[] = []
  for (const l of linhas) {
    if (!l.midia_path) continue
    const chave = hashFigurinha(l.dados) ?? l.midia_path
    if (vistas.has(chave)) continue
    vistas.add(chave)
    saida.push({ id: l.id, midia_path: l.midia_path, chave })
    if (saida.length >= max) break
  }
  return saida
}

/** Últimas figurinhas recebidas ou enviadas nas conversas que o usuário vê (a RLS filtra). */
export function useRecentesFigurinhas(ativo = true) {
  return useQuery({
    queryKey: CHAVE_RECENTES,
    enabled: ativo,
    staleTime: 30_000,
    queryFn: async (): Promise<FigurinhaRecente[]> => {
      const { data, error } = await supabase
        .from('mensagens')
        .select('id, midia_path, dados')
        .eq('tipo', 'figurinha')
        .not('midia_path', 'is', null)
        .order('criado_em', { ascending: false })
        .limit(LEITURA_RECENTES)
      if (error) throw error
      return deduplicarRecentes(data)
    },
  })
}

/** Caminho da favorita de uma mensagem de figurinha (o arquivo da favorita é `{conta}/figurinhas/{hash}.webp`). */
export function caminhoFavoritaDe(m: { conta_id: string; dados: Json | null }): string | null {
  const hash = hashFigurinha(m.dados)
  return hash && m.conta_id ? `${m.conta_id}/figurinhas/${hash}.webp` : null
}

/** Favoritar (pela mensagem) ou remover (pelo caminho da favorita). */
export function useAlternarFavorita() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { mensagemId: string; remover: string | null }) =>
      v.remover
        ? api.delete('/api/figurinhas/favoritas', { midiaPath: v.remover })
        : api.post('/api/figurinhas/favoritas', { mensagemId: v.mensagemId }),
    onSuccess: (_r, v) => toast.success(v.remover ? 'Removida das favoritas' : 'Figurinha favoritada'),
    onError: avisarErro,
    onSettled: () => void qc.invalidateQueries({ queryKey: CHAVE_FAVORITAS }),
  })
}
