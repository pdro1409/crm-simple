import { useCallback } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { api } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { LeadMovimento, Negocio, NegocioArquivo } from '@/lib/tipos'
import { PREFIXO_COLUNAS, PREFIXO_CONTAGENS, PREFIXO_SOMAS } from '../funil/hooks-quadro'

export const BUCKET_NEGOCIOS = 'negocios'
/** Mesmo limite da API e do bucket. */
export const LIMITE_ARQUIVO = 20 * 1024 * 1024
export const MSG_ARQUIVO_GRANDE = 'O arquivo passa do limite de 20 MB.'
/** Mesmos tipos do bucket `negocios` (migration de storage). */
export const MIMES_ACEITOS = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
] as const
export const ACCEPT_ARQUIVOS = `${MIMES_ACEITOS.join(',')},.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.txt`

const EXTENSOES = /\.(pdf|jpe?g|png|webp|docx?|xlsx?|txt)$/i

/** Erro local antes de enviar (tamanho e tipo), ou null. */
export function erroDoArquivo(arquivo: Pick<File, 'size' | 'type' | 'name'>): string | null {
  if (arquivo.size > LIMITE_ARQUIVO) return MSG_ARQUIVO_GRANDE
  const tipoOk = (MIMES_ACEITOS as readonly string[]).includes(arquivo.type) || (!arquivo.type && EXTENSOES.test(arquivo.name))
  if (!tipoOk) return 'Formato não aceito. Envie PDF, imagem (jpg, png, webp), Word, Excel ou texto.'
  return null
}

export type NegocioResumo = Pick<
  Negocio,
  'id' | 'lead_id' | 'funil_id' | 'etapa_id' | 'titulo' | 'valor' | 'fechado_em' | 'criado_em'
>

export type LeadDoNegocio = { id: string; nome: string | null; telefone: string; foto_path: string | null }

export type NegocioDetalhe = NegocioResumo &
  Pick<Negocio, 'atualizado_em' | 'criado_por' | 'ganho_por' | 'numero' | 'valor_manual'> & {
  lead: LeadDoNegocio | null
}

export type TotaisLead = { ganho: number; em_aberto: number; perdido: number }

const CAMPOS_RESUMO = 'id, lead_id, funil_id, etapa_id, titulo, valor, fechado_em, criado_em'

/** Prefixos das consultas que mostram negócios (invalidadas a cada mudança). */
const AFETADAS = [
  'negocio',
  'negocios-lead',
  'lead-totais',
  'movimentos-negocio',
  'movimentos',
  'leads',
  PREFIXO_COLUNAS,
  PREFIXO_SOMAS,
  PREFIXO_CONTAGENS,
] as const

export function invalidarNegocios(qc: QueryClient) {
  for (const p of AFETADAS) void qc.invalidateQueries({ queryKey: [p] })
}

/* ---------- Leitura ---------- */

export function useNegocio(negocioId: string | null) {
  const qc = useQueryClient()
  const consulta = useQuery({
    queryKey: ['negocio', negocioId],
    enabled: Boolean(negocioId),
    queryFn: async (): Promise<NegocioDetalhe | null> => {
      const { data, error } = await supabase
        .from('negocios')
        .select(
          `${CAMPOS_RESUMO}, numero, valor_manual, atualizado_em, criado_por, ganho_por, lead:leads(id, nome, telefone, foto_path)`,
        )
        .eq('id', negocioId!)
        .maybeSingle()
      if (error) throw error
      return data as unknown as NegocioDetalhe | null
    },
  })
  const invalidar = () => {
    void qc.invalidateQueries({ queryKey: ['negocio', negocioId] })
    void qc.invalidateQueries({ queryKey: ['movimentos-negocio', negocioId] })
  }
  useRealtime('negocios', invalidar, {
    filtro: `id=eq.${negocioId}`,
    ativo: Boolean(negocioId),
    eventos: ['UPDATE'],
    aoReconectar: invalidar,
  })
  // DELETE com filtro não chega: sem filtro, só recarrega se for este negócio (o painel vira "não encontrado").
  useRealtime(
    'negocios',
    (p) => {
      if ((p.old as { id?: string } | undefined)?.id === negocioId) void qc.invalidateQueries({ queryKey: ['negocio', negocioId] })
    },
    { ativo: Boolean(negocioId), eventos: ['DELETE'] },
  )
  useRealtime(
    'lead_movimentos',
    () => void qc.invalidateQueries({ queryKey: ['movimentos-negocio', negocioId] }),
    { filtro: `negocio_id=eq.${negocioId}`, ativo: Boolean(negocioId), eventos: ['INSERT'] },
  )
  return consulta
}

/** Negócios do lead (abertos e fechados), do mais recente ao mais antigo. */
export function useNegociosDoLead(leadId: string | null | undefined) {
  const qc = useQueryClient()
  const consulta = useQuery({
    queryKey: ['negocios-lead', leadId],
    enabled: Boolean(leadId),
    queryFn: async (): Promise<NegocioResumo[]> => {
      const { data, error } = await supabase
        .from('negocios')
        .select(CAMPOS_RESUMO)
        .eq('lead_id', leadId!)
        .order('criado_em', { ascending: false })
      if (error) throw error
      return data
    },
  })
  const invalidar = () => {
    void qc.invalidateQueries({ queryKey: ['negocios-lead', leadId] })
    void qc.invalidateQueries({ queryKey: ['lead-totais', leadId] })
  }
  useRealtime('negocios', invalidar, {
    filtro: `lead_id=eq.${leadId}`,
    ativo: Boolean(leadId),
    eventos: ['INSERT', 'UPDATE'],
    aoReconectar: invalidar,
  })
  // DELETE com filtro não chega: sem filtro, só recarrega se o negócio é deste lead.
  useRealtime(
    'negocios',
    (p) => {
      const id = (p.old as { id?: string }).id
      if (consulta.data?.some((n) => n.id === id)) invalidar()
    },
    { ativo: Boolean(leadId), eventos: ['DELETE'] },
  )
  return consulta
}

/** Ganho, Em aberto e Perdido do lead (`lead_totais`: uma linha por lead visível, zeros sem negócio). */
export function useTotaisLead(leadId: string | null | undefined) {
  return useQuery({
    queryKey: ['lead-totais', leadId],
    enabled: Boolean(leadId),
    queryFn: async (): Promise<TotaisLead> => {
      const { data, error } = await supabase
        .from('lead_totais')
        .select('ganho, em_aberto, perdido')
        .eq('lead_id', leadId!)
        .maybeSingle()
      if (error) throw error
      return { ganho: data?.ganho ?? 0, em_aberto: data?.em_aberto ?? 0, perdido: data?.perdido ?? 0 }
    },
  })
}

export function useArquivosNegocio(negocioId: string | null) {
  const qc = useQueryClient()
  const consulta = useQuery({
    queryKey: ['negocio-arquivos', negocioId],
    enabled: Boolean(negocioId),
    queryFn: async (): Promise<NegocioArquivo[]> => {
      const { data, error } = await supabase
        .from('negocio_arquivos')
        .select('*')
        .eq('negocio_id', negocioId!)
        .order('criado_em', { ascending: false })
      if (error) throw error
      return data
    },
  })
  const invalidar = () => void qc.invalidateQueries({ queryKey: ['negocio-arquivos', negocioId] })
  useRealtime('negocio_arquivos', invalidar, {
    filtro: `negocio_id=eq.${negocioId}`,
    ativo: Boolean(negocioId),
    eventos: ['INSERT', 'UPDATE'],
    aoReconectar: invalidar,
  })
  useRealtime(
    'negocio_arquivos',
    (p) => {
      const id = (p.old as { id?: string }).id
      if (consulta.data?.some((a) => a.id === id)) invalidar()
    },
    { ativo: Boolean(negocioId), eventos: ['DELETE'] },
  )
  return consulta
}

/** Histórico de movimentos do negócio. */
export function useMovimentosNegocio(negocioId: string | null) {
  return useQuery({
    queryKey: ['movimentos-negocio', negocioId],
    enabled: Boolean(negocioId),
    queryFn: async (): Promise<LeadMovimento[]> => {
      const { data, error } = await supabase
        .from('lead_movimentos')
        .select('*')
        .eq('negocio_id', negocioId!)
        .order('criado_em', { ascending: false })
        .limit(50)
      if (error) throw error
      return data
    },
  })
}

/** URL assinada (60 s) para baixar o arquivo com o nome exibido. */
export async function baixarArquivoNegocio(arquivo: Pick<NegocioArquivo, 'path' | 'nome'>): Promise<void> {
  const { data, error } = await supabase.storage
    .from(BUCKET_NEGOCIOS)
    .createSignedUrl(arquivo.path, 60, { download: arquivo.nome })
  if (error) throw error
  const a = document.createElement('a')
  a.href = data.signedUrl
  a.rel = 'noreferrer'
  a.download = arquivo.nome
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/* ---------- Painel na URL ---------- */

/** `?negocio=<id>`: abre o painel do negócio na página atual (Funil, Leads, Mensagens). */
export function useNegocioNaUrl(): [string | null, (id: string | null) => void] {
  const [params, setParams] = useSearchParams()
  const aberto = params.get('negocio')
  const abrir = useCallback(
    (id: string | null) =>
      setParams((atual) => {
        const p = new URLSearchParams(atual)
        if (id) p.set('negocio', id)
        else p.delete('negocio')
        return p
      }),
    [setParams],
  )
  return [aberto && /^[\w-]{1,64}$/.test(aberto) ? aberto : null, abrir]
}

/* ---------- Escrita (API) ---------- */

export type NovoNegocio = { leadId: string; etapaId: string; titulo?: string | null; valor?: number | null }

export function useCriarNegocio() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (corpo: NovoNegocio) => api.post<Negocio>('/api/negocios', corpo),
    onSuccess: () => invalidarNegocios(qc),
  })
}

export function useEditarNegocio() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, ...corpo }: { id: string; titulo?: string | null; valor?: number | null }) =>
      api.patch<Negocio>(`/api/negocios/${id}`, corpo),
    onSuccess: (linha, v) => {
      qc.setQueryData<NegocioDetalhe | null>(['negocio', v.id], (n) =>
        n && linha ? { ...n, titulo: linha.titulo, valor: linha.valor, valor_manual: linha.valor_manual ?? n.valor_manual } : n,
      )
      invalidarNegocios(qc)
    },
  })
}

export function useMoverNegocio() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, etapaId }: { id: string; etapaId: string }) =>
      api.post<Negocio>(`/api/negocios/${id}/mover`, { etapaId }),
    onSettled: () => invalidarNegocios(qc),
  })
}

export function useExcluirNegocio() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/negocios/${id}`),
    onSuccess: (_r, id) => {
      qc.removeQueries({ queryKey: ['negocio', id] })
      qc.removeQueries({ queryKey: ['negocio-arquivos', id] })
      invalidarNegocios(qc)
    },
  })
}

export function useEnviarArquivo(negocioId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (arquivo: File) => {
      const corpo = new FormData()
      corpo.append('arquivo', arquivo, arquivo.name)
      return api.post<NegocioArquivo>(`/api/negocios/${negocioId}/arquivos`, corpo)
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['negocio-arquivos', negocioId] }),
  })
}

export function useSalvarDaMensagem() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ negocioId, mensagemId }: { negocioId: string; mensagemId: string }) =>
      api.post<NegocioArquivo>(`/api/negocios/${negocioId}/arquivos/da-mensagem`, { mensagemId }),
    onSuccess: (_r, v) => void qc.invalidateQueries({ queryKey: ['negocio-arquivos', v.negocioId] }),
  })
}

export function useRenomearArquivo() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, nome }: { id: string; nome: string; negocioId: string }) =>
      api.patch<NegocioArquivo>(`/api/negocio-arquivos/${id}`, { nome }),
    onSuccess: (_r, v) => void qc.invalidateQueries({ queryKey: ['negocio-arquivos', v.negocioId] }),
  })
}

export function useApagarArquivo() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id }: { id: string; negocioId: string }) => api.delete(`/api/negocio-arquivos/${id}`),
    onSuccess: (_r, v) => void qc.invalidateQueries({ queryKey: ['negocio-arquivos', v.negocioId] }),
  })
}
