import { useMemo, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import { useMembros } from '../config/hooks'
import { useConexoes } from '../conexoes/hooks'
import { useFunis } from '../funil/hooks-funis'
import { useTags } from '../tags/hooks'
import type { Referencias } from './resumo'
import { umOuNada } from './status'
import type {
  AutomacaoEditor,
  AutomacaoLinha,
  AutomacaoLista,
  ErroGrafo,
  GrupoAutomacao,
  Grafo,
  OpcoesSaida,
  Reentrada,
  RascunhoLinha,
  TipoGatilho,
} from './tipos'

export const CHAVE_LISTA = ['automacoes'] as const
export const CHAVE_GRUPOS = ['automacao-grupos'] as const
export const chaveAutomacao = (id: string) => ['automacao', id] as const

type LinhaBruta = AutomacaoLinha & { rascunho?: unknown; versao?: unknown }

/**
 * Lista da tela Automações. Com `automacoes.ver` (`completo`) lê todos os fluxos, rascunho e versão (RLS);
 * sem ela, a RLS só deixa ver as ativas, sem rascunho nem versão.
 */
export function useAutomacoes(completo: boolean) {
  return useQuery({
    queryKey: [...CHAVE_LISTA, completo ? 'completo' : 'ativas'],
    // Quem só vê as ativas não recebe pelo Realtime o UPDATE que tira o fluxo do que ele pode ver (pausar, excluir: a RLS
    // dele já não deixa a linha nova passar). Então relê ao voltar para a janela e a cada minuto.
    ...(completo ? {} : { refetchOnWindowFocus: 'always' as const, refetchInterval: 60_000 }),
    queryFn: async (): Promise<AutomacaoLista[]> => {
      const colunas = completo
        ? '*, rascunho:automacao_rascunhos(atualizado_em, atualizado_por, gatilho_tipo, grafo), ' +
          'versao:automacao_versoes!automacoes_versao_publicada_fk(numero, publicado_em)'
        : '*'
      const { data, error } = await supabase
        .from('automacoes')
        .select(colunas)
        .is('excluido_em', null)
        .order('nome')
      if (error) throw error
      return ((data ?? []) as unknown as LinhaBruta[]).map((a) => ({
        ...a,
        rascunho: umOuNada(a.rascunho as AutomacaoLista['rascunho'] | AutomacaoLista['rascunho'][]),
        versao: umOuNada(a.versao as AutomacaoLista['versao'] | AutomacaoLista['versao'][]),
      }))
    },
  })
}

export function useGruposAutomacao() {
  return useQuery({
    queryKey: CHAVE_GRUPOS,
    queryFn: async (): Promise<GrupoAutomacao[]> => {
      const { data, error } = await supabase.from('automacao_grupos').select('*').order('nome')
      if (error) throw error
      return data
    },
  })
}

/** Automação aberta no editor, com o rascunho inteiro e a versão publicada. `null` = não existe (ou excluída). */
export function useAutomacao(id: string) {
  return useQuery({
    queryKey: chaveAutomacao(id),
    // O editor lê o rascunho e a base uma vez, ao montar. Cache de uma visita anterior traria rascunho e base
    // velhos (o próximo salvamento daria 409 consigo mesmo): sem cache entre montagens, cada abertura relê.
    staleTime: Infinity,
    gcTime: 0,
    queryFn: async (): Promise<AutomacaoEditor | null> => {
      const { data, error } = await supabase
        .from('automacoes')
        .select(
          '*, rascunho:automacao_rascunhos(*), versao:automacao_versoes!automacoes_versao_publicada_fk(numero, publicado_em)',
        )
        .eq('id', id)
        .is('excluido_em', null)
        .maybeSingle()
      if (error) {
        // id que não é uuid → 22P02: trata como não encontrada.
        if (error.code === '22P02') return null
        throw error
      }
      if (!data) return null
      const a = data as unknown as LinhaBruta
      return {
        ...a,
        rascunho: umOuNada(a.rascunho as RascunhoLinha | RascunhoLinha[]),
        versao: umOuNada(a.versao as AutomacaoEditor['versao'] | AutomacaoEditor['versao'][]),
      }
    },
  })
}

/** Lista e grupos acompanham o que outra pessoa muda (Realtime; RLS vale). Rajadas viram uma releitura só. */
export function useAutomacoesTempoReal(ativo = true) {
  const qc = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const invalidar = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      void qc.invalidateQueries({ queryKey: CHAVE_LISTA })
      void qc.invalidateQueries({ queryKey: CHAVE_GRUPOS })
    }, 250)
  }
  // DELETE chega só com o id e, em grupos, também para quem é de outra conta: ignora id que não está na tela.
  const aoMudarGrupo = (payload: { eventType: string; old: Record<string, unknown> }) => {
    if (payload.eventType === 'DELETE') {
      const grupos = qc.getQueryData<GrupoAutomacao[]>(CHAVE_GRUPOS)
      const id = payload.old?.id
      if (!grupos?.some((g) => g.id === id)) return
    }
    invalidar()
  }
  const opcoes = { ativo, aoReconectar: invalidar }
  useRealtime('automacoes', invalidar, opcoes)
  useRealtime('automacao_grupos', aoMudarGrupo, opcoes)
  useRealtime('automacao_rascunhos', invalidar, opcoes)
}

/** Nomes de etapas, tags, membros e conexões para resumos e referências quebradas. */
export function useReferencias(): Referencias {
  const funis = useFunis()
  const tags = useTags()
  const membros = useMembros()
  const conexoes = useConexoes()
  return useMemo(() => {
    const etapas = new Map<string, { nome: string; funilNome: string }>()
    for (const f of funis.data ?? []) for (const e of f.etapas) etapas.set(e.id, { nome: e.nome, funilNome: f.nome })
    return {
      carregado: Boolean(funis.data && tags.data && membros.data && conexoes.data),
      etapas,
      tags: new Map((tags.data ?? []).map((t) => [t.id, { nome: t.nome }])),
      membros: new Map((membros.data ?? []).map((m) => [m.usuario_id, { nome: m.nome }])),
      conexoes: new Map((conexoes.data ?? []).map((c) => [c.id, { nome: c.nome }])),
    }
  }, [funis.data, tags.data, membros.data, conexoes.data])
}

function useInvalidarLista() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: CHAVE_LISTA })
    void qc.invalidateQueries({ queryKey: CHAVE_GRUPOS })
  }
}

export function useCriarAutomacao() {
  const invalidar = useInvalidarLista()
  return useMutation({
    mutationFn: (corpo: { nome: string; gatilho: { tipo: TipoGatilho }; grupoId: string | null }) =>
      api.post<AutomacaoLinha>('/api/automacoes', corpo),
    onSuccess: invalidar,
  })
}

export function useCriarGrupo() {
  const invalidar = useInvalidarLista()
  return useMutation({
    mutationFn: (nome: string) => api.post<GrupoAutomacao>('/api/automacao-grupos', { nome }),
    onSuccess: invalidar,
  })
}

export function useRenomearGrupo() {
  const invalidar = useInvalidarLista()
  return useMutation({
    mutationFn: ({ id, nome }: { id: string; nome: string }) => api.patch<GrupoAutomacao>(`/api/automacao-grupos/${id}`, { nome }),
    onSuccess: invalidar,
  })
}

export function useExcluirGrupo() {
  const invalidar = useInvalidarLista()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/automacao-grupos/${id}`),
    onSuccess: invalidar,
    onError: avisarErro,
  })
}

export function useDuplicarAutomacao() {
  const invalidar = useInvalidarLista()
  return useMutation({
    mutationFn: (id: string) => api.post<{ id: string }>(`/api/automacoes/${id}/duplicar`),
    onSuccess: invalidar,
    onError: avisarErro,
  })
}

export function useMoverParaGrupo() {
  const qc = useQueryClient()
  const invalidar = useInvalidarLista()
  return useMutation({
    mutationFn: ({ id, grupoId }: { id: string; grupoId: string | null }) =>
      api.patch<AutomacaoLinha>(`/api/automacoes/${id}`, { grupoId }),
    onSuccess: (_r, { id }) => {
      invalidar()
      void qc.invalidateQueries({ queryKey: chaveAutomacao(id) })
    },
    onError: avisarErro,
  })
}

export function usePausarAtivar() {
  const qc = useQueryClient()
  const invalidar = useInvalidarLista()
  return useMutation({
    mutationFn: ({ id, acao }: { id: string; acao: 'pausar' | 'ativar' }) => api.post(`/api/automacoes/${id}/${acao}`),
    onSuccess: (_r, { id }) => {
      invalidar()
      void qc.invalidateQueries({ queryKey: chaveAutomacao(id) })
    },
    onError: avisarErro,
  })
}

export function useExcluirAutomacao() {
  const invalidar = useInvalidarLista()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/automacoes/${id}`),
    onSuccess: invalidar,
    onError: avisarErro,
  })
}

export type RespostaSalvar = AutomacaoLinha & { rascunho: RascunhoLinha; atualizadoEm: string }
export type RespostaPublicar = RespostaSalvar & { versaoId: string }

export function salvarRascunho(
  id: string,
  corpo: {
    nome?: string
    grafo: Grafo
    reentrada: Reentrada
    saida: OpcoesSaida
    baseAtualizadoEm: string
    forcar?: boolean
  },
) {
  return api.patch<RespostaSalvar>(`/api/automacoes/${id}`, corpo)
}

export function publicarAutomacao(id: string, baseAtualizadoEm: string) {
  return api.post<RespostaPublicar>(`/api/automacoes/${id}/publicar`, { baseAtualizadoEm })
}

export function errosDoGrafo(dados: Record<string, unknown>): ErroGrafo[] {
  const erros = dados.erros
  if (!Array.isArray(erros)) return []
  return erros
    .filter((e): e is ErroGrafo => typeof e === 'object' && e !== null && typeof (e as ErroGrafo).mensagem === 'string')
    .map((e) => ({ mensagem: e.mensagem, ...(e.noId ? { noId: e.noId } : {}) }))
}

export type Midia = { path: string; mime: string; nome: string }

export function enviarMidia(arquivo: File, tipo: 'imagem' | 'documento') {
  const fd = new FormData()
  fd.append('tipo', tipo)
  fd.append('arquivo', arquivo)
  return api.post<Midia>('/api/automacoes/midia', fd)
}

// ---------------------------------------------------------------------------
// Exportar e importar
// ---------------------------------------------------------------------------

export type TipoReferencia = 'etapa' | 'tag' | 'membro' | 'conexao'

/** Registro citado no arquivo, com a sugestão da API: id de um registro da conta, "criar" ou null (vazio). */
export type ReferenciaImportacao = {
  chave: string
  tipo: TipoReferencia
  nome: string
  funil?: string
  usos: number
  sugestao: string | null
}

export type AnaliseImportacao = {
  formato: 'atendy' | 'datacrazy'
  automacoes: { nome: string; grupo: string | null; passos: number }[]
  avisos: string[]
  referencias: ReferenciaImportacao[]
  podeCriar: { etapa: boolean; tag: boolean }
}

/** Escolha por chave: id, "criar" (etapa e tag) ou null (deixar vazio). */
export type Correspondencias = Record<string, string | null>

/** Limite do arquivo (igual ao da API). */
export const MAX_BYTES_IMPORTACAO = 900 * 1024

/** Lê o arquivo escolhido como JSON (com as mensagens de erro para a pessoa). */
export async function lerArquivoJson(arquivo: File): Promise<unknown> {
  if (arquivo.size > MAX_BYTES_IMPORTACAO) throw new Error('O arquivo passa do limite de 900 KB.')
  const texto = await arquivo.text()
  try {
    return JSON.parse(texto)
  } catch {
    throw new Error('O arquivo não é um JSON válido.')
  }
}

export function useAnalisarImportacao() {
  return useMutation({
    mutationFn: (arquivo: unknown) => api.post<AnaliseImportacao>('/api/automacoes/importar/analisar', { arquivo }),
  })
}

export function useImportarAutomacoes() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (corpo: { arquivo: unknown; correspondencias: Correspondencias }) =>
      api.post<{ ids: string[]; avisos: string[] }>('/api/automacoes/importar', corpo),
    onSuccess: () => {
      // A importação pode ter criado funis, etapas, tags e grupos.
      for (const queryKey of [CHAVE_LISTA, CHAVE_GRUPOS, ['funis'], ['tags']]) void qc.invalidateQueries({ queryKey })
    },
  })
}

/** Nome do arquivo exportado: `automacoes-AAAA-MM-DD.json` (uma só: o nome dela). */
export function nomeArquivoExportado(nomes: string[], hoje = new Date()): string {
  const data = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`
  const base =
    nomes.length === 1
      ? nomes[0]!
          .normalize('NFD')
          .replace(/\p{M}/gu, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 60) || 'automacao'
      : 'automacoes'
  return `${base}-${data}.json`
}

export function useExportarAutomacoes() {
  return useMutation({
    mutationFn: async (alvo: { ids: string[]; nomes: string[] }) => {
      const arquivo = await api.post<unknown>('/api/automacoes/exportar', { ids: alvo.ids })
      const blob = new Blob([JSON.stringify(arquivo)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = nomeArquivoExportado(alvo.nomes)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    },
    onError: avisarErro,
  })
}

// ---------------------------------------------------------------------------------------------
// Disparo manual (caixa de envio do chat e ficha do lead).

/** Automação que dá para disparar à mão: publicada, ativa e com gatilho "manual" na versão publicada. */
export type AutomacaoManual = { id: string; nome: string }

/**
 * Automações publicadas, ativas e com gatilho manual (`GET /api/automacoes/manuais`). Vem da API porque o gatilho
 * mora na versão publicada (`automacao_versoes`), que a RLS só mostra a quem tem `automacoes.ver`.
 */
export function useAutomacoesManuais(ativo = true) {
  return useQuery({
    queryKey: [...CHAVE_LISTA, 'manuais'],
    enabled: ativo,
    staleTime: 60_000,
    queryFn: ({ signal }) => api.get<AutomacaoManual[]>('/api/automacoes/manuais', signal),
  })
}

/** Dispara a automação manual para o lead, nesta conversa (`POST /api/leads/:id/automacoes/:automacaoId/disparar`). */
export function useDispararAutomacao(leadId: string) {
  return useMutation({
    mutationFn: ({ automacaoId, conversaId }: { automacaoId: string; conversaId?: string }) =>
      api.post<{ eventoId: number }>(`/api/leads/${leadId}/automacoes/${automacaoId}/disparar`, conversaId ? { conversaId } : {}),
  })
}
