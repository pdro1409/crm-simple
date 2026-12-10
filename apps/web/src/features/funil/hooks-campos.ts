import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Database } from '@/lib/tipos-db'
import { PREFIXO_COLUNAS } from './hooks-quadro'
import { invalidarDetalhesNegocio, PREFIXO_CAMPOS_FUNIL } from './tempo-real-card'

export type FunilCampo = Database['public']['Tables']['funil_campos']['Row']
export type TipoCampo = 'texto' | 'numero' | 'data' | 'lista' | 'sim_nao'

export const TIPOS_CAMPO: readonly TipoCampo[] = ['texto', 'numero', 'data', 'lista', 'sim_nao']

export const ROTULO_TIPO_CAMPO: Record<TipoCampo, string> = {
  texto: 'Texto',
  numero: 'Número',
  data: 'Data',
  lista: 'Lista',
  sim_nao: 'Sim/Não',
}

export { PREFIXO_CAMPOS_FUNIL }
export const chaveCamposFunil = (funilId: string) => [PREFIXO_CAMPOS_FUNIL, funilId] as const

/** Campos adicionais do funil, na ordem (`posicao`). */
export function useCamposFunil(funilId: string) {
  const qc = useQueryClient()
  const consulta = useQuery({
    queryKey: chaveCamposFunil(funilId),
    queryFn: async (): Promise<FunilCampo[]> => {
      const { data, error } = await supabase
        .from('funil_campos')
        .select('*')
        .eq('funil_id', funilId)
        .order('posicao')
        .order('criado_em')
      if (error) throw error
      return data
    },
  })
  const invalidar = () => void qc.invalidateQueries({ queryKey: chaveCamposFunil(funilId) })
  useRealtime('funil_campos', invalidar, {
    filtro: `funil_id=eq.${funilId}`,
    eventos: ['INSERT', 'UPDATE'],
    aoReconectar: invalidar,
  })
  // DELETE com filtro não chega: sem filtro, só recarrega se o campo é deste funil.
  useRealtime(
    'funil_campos',
    (p) => {
      const id = (p.old as { id?: string }).id
      if (consulta.data?.some((c) => c.id === id)) invalidar()
    },
    { eventos: ['DELETE'] },
  )
  return consulta
}

/**
 * Lê as opções de um campo Lista (uma por linha): apara, ignora linhas vazias.
 * Regra da API: 1–50 opções, cada uma até 60 caracteres, sem repetir.
 */
export function lerOpcoes(texto: string): { opcoes: string[] } | { erro: string } {
  const opcoes = texto
    .split('\n')
    .map((o) => o.trim())
    .filter(Boolean)
  if (opcoes.length === 0) return { erro: 'Informe ao menos uma opção.' }
  if (opcoes.length > 50) return { erro: 'Máximo de 50 opções.' }
  const longa = opcoes.find((o) => o.length > 60)
  if (longa) return { erro: `Opção com mais de 60 caracteres: "${longa.slice(0, 20)}…"` }
  const repetida = opcoes.find((o, i) => opcoes.indexOf(o) !== i)
  if (repetida) return { erro: `Opção repetida: "${repetida}"` }
  return { opcoes }
}

function useAoMudarCampos(funilId: string) {
  const qc = useQueryClient()
  return () => void qc.invalidateQueries({ queryKey: chaveCamposFunil(funilId) })
}

/** `POST /api/funis/:id/campos`. Sem toast: o erro aparece no formulário. */
export function useCriarCampo(funilId: string) {
  const aoMudar = useAoMudarCampos(funilId)
  return useMutation({
    mutationFn: (corpo: { nome: string; tipo: TipoCampo; opcoes?: string[] }) =>
      api.post<FunilCampo>(`/api/funis/${funilId}/campos`, corpo),
    onSuccess: aoMudar,
  })
}

/** `PATCH /api/funil-campos/:id` (nome, opções). O tipo não muda. */
export function useEditarCampo(funilId: string) {
  const aoMudar = useAoMudarCampos(funilId)
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...corpo }: { id: string; nome?: string; opcoes?: string[] }) =>
      api.patch<FunilCampo>(`/api/funil-campos/${id}`, corpo),
    onSuccess: () => {
      aoMudar()
      // Nome e opções aparecem no card e no painel do negócio.
      invalidarDetalhesNegocio(qc)
    },
  })
}

/** `PUT /api/funis/:id/campos/ordem`. Otimista: a lista muda na hora e volta se der erro. */
export function useReordenarCampos(funilId: string) {
  const qc = useQueryClient()
  const chave = chaveCamposFunil(funilId)
  return useMutation({
    mutationFn: (ids: string[]) => api.put<FunilCampo[]>(`/api/funis/${funilId}/campos/ordem`, { ids }),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: chave })
      const antes = qc.getQueryData<FunilCampo[]>(chave)
      if (antes) {
        const porId = new Map(antes.map((c) => [c.id, c]))
        qc.setQueryData<FunilCampo[]>(
          chave,
          ids.flatMap((id, i) => {
            const c = porId.get(id)
            return c ? [{ ...c, posicao: i }] : []
          }),
        )
      }
      return { antes }
    },
    onError: (e, _ids, ctx) => {
      if (ctx?.antes) qc.setQueryData(chave, ctx.antes)
      avisarErro(e)
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: chave })
      invalidarDetalhesNegocio(qc)
    },
  })
}

/** `DELETE /api/funil-campos/:id`: apaga os valores preenchidos nos negócios (cascade). */
export function useExcluirCampo(funilId: string) {
  const aoMudar = useAoMudarCampos(funilId)
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/funil-campos/${id}`),
    onSuccess: () => {
      aoMudar()
      void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS] })
      invalidarDetalhesNegocio(qc)
    },
  })
}
