import { useEffect, useRef } from 'react'
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
  type UseQueryResult,
  type QueryKey,
} from '@tanstack/react-query'
import { api, ApiError, avisarErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { previaDoEmbed, tipoPrevia } from '@/lib/previas'
import { supabase } from '@/lib/supabase'
import type { Conversa, MensagemTipo } from '@/lib/tipos'
import { leadIdPorDocumento } from '../ficha/hooks'
import { aplicarFiltrosConversas, selectConversas, type FiltrosInbox } from './filtros'
import { aplicarAba, ORDEM_ABAS, type AbaAtendimento } from './abas-atendimento'
import { CHAVE_NAO_LIDAS } from './hooks-nao-lidas'

export const TAMANHO_PAGINA_CONVERSAS = 30

export type LeadResumo = {
  id: string
  nome: string | null
  telefone: string
  foto_path: string | null
  /** Etapa do funil (chip na lista); ausente em selects antigos. */
  etapa_id?: string | null
  /** Atendente principal do lead (`leads.responsavel_id`); ausente em selects antigos. */
  responsavel_id?: string | null
  aniversario_dia?: number | null
  aniversario_mes?: number | null
  lead_tags: { tag_id: string }[]
}

export type ConversaItem = Pick<
  Conversa,
  'id' | 'lead_id' | 'conexao_id' | 'responsavel_id' | 'nao_lidas' | 'ultima_mensagem_em'
> &
  Partial<Pick<Conversa, 'situacao' | 'espera_ate' | 'aguardando_desde'>> & {
  lead: LeadResumo
  /** Prévia da última mensagem (`conversa_previas`; `null` antes da 1ª mensagem). */
  previa: string | null
  /** Tipo da última mensagem (ícone na lista). */
  previaTipo?: MensagemTipo | null
}

export function useConversas(filtros: FiltrosInbox, usuarioId: string) {
  const qc = useQueryClient()
  return useInfiniteQuery({
    queryKey: ['conversas', filtros, usuarioId],
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }): Promise<ConversaItem[]> => {
      const base = supabase
        .from('conversas')
        .select(selectConversas(filtros))
        .abortSignal(signal)
      const documentoLeadId = await leadIdPorDocumento(qc, filtros.busca)
      const { data, error } = await aplicarFiltrosConversas(
        aplicarAba(base, filtros.aba, filtros.escopo, usuarioId),
        filtros,
        documentoLeadId,
      )
        .order('ultima_mensagem_em', { ascending: false, nullsFirst: false })
        .order('id')
        .range(pageParam, pageParam + TAMANHO_PAGINA_CONVERSAS - 1)
      if (error) throw error
      type Linha = Omit<ConversaItem, 'previa' | 'previaTipo'> & {
        lead: LeadResumo & { filtro?: unknown }
        previas?: Parameters<typeof previaDoEmbed>[0]
      }
      return (data as unknown as Linha[]).map(({ lead: { filtro: _f, ...lead }, previas, ...c }) => ({
        ...c,
        lead,
        previa: previaDoEmbed(previas),
        previaTipo: tipoPrevia(previas),
      }))
    },
    getNextPageParam: (ultima, todas) =>
      ultima.length === TAMANHO_PAGINA_CONVERSAS ? todas.length * TAMANHO_PAGINA_CONVERSAS : undefined,
  })
}

/** Contadores das abas (fora do prefixo `['conversas']`: o cache deles não é uma lista paginada). */
export const CHAVE_CONTADORES = 'conversas-contadores'

export type ContadoresAbas = Partial<Record<AbaAtendimento, number>>

/**
 * Um `count: 'exact', head: true` por aba, em paralelo, com os mesmos filtros e escopo da lista. Recarregado pelo
 * Realtime da lista (`useConversasTempoReal`) e pelas ações de atendimento.
 */
export function useContadoresAbas(filtros: FiltrosInbox, usuarioId: string) {
  const qc = useQueryClient()
  // A aba atual não muda a contagem: a chave é dos filtros sem ela.
  const { aba: _aba, ...semAba } = filtros
  return useQuery({
    queryKey: [CHAVE_CONTADORES, semAba, usuarioId],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }): Promise<ContadoresAbas> => {
      const documentoLeadId = await leadIdPorDocumento(qc, filtros.busca)
      const totais = await Promise.all(
        ORDEM_ABAS.map(async (aba) => {
          const base = supabase
            .from('conversas')
            .select(selectConversas(filtros), { count: 'exact', head: true })
            .abortSignal(signal)
          const { count, error } = await aplicarFiltrosConversas(
            aplicarAba(base, aba, filtros.escopo, usuarioId),
            filtros,
            documentoLeadId,
          )
          if (error) throw error
          return [aba, count ?? 0] as const
        }),
      )
      return Object.fromEntries(totais)
    },
  })
}

/** Recarrega a lista e os contadores das abas. */
export function invalidarListaConversas(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['conversas'] })
  void qc.invalidateQueries({ queryKey: [CHAVE_CONTADORES] })
}

/** Realtime: qualquer mudança em conversas/leads/tags recarrega a lista e os contadores (com folga de 400 ms). */
export function useConversasTempoReal() {
  const qc = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const agendar = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => invalidarListaConversas(qc), 400)
  }

  function conhecida(campo: 'id' | 'lead_id', valor: unknown): boolean {
    const dados = qc.getQueriesData<InfiniteData<ConversaItem[]>>({ queryKey: ['conversas'] })
    return dados.some(([, d]) => d?.pages.some((p) => p.some((c) => c[campo] === valor)))
  }

  const ressincronizar = () => invalidarListaConversas(qc)
  useRealtime(
    'conversas',
    (p) => {
      if (p.eventType === 'DELETE') {
        if (conhecida('id', (p.old as { id?: string }).id)) agendar()
        return
      }
      agendar()
    },
    { aoReconectar: ressincronizar },
  )
  // A prévia mora em `conversa_previas` (sem DELETE próprio: sai junto com a conversa).
  useRealtime(
    'conversa_previas',
    (p) => {
      if (conhecida('id', (p.new as { conversa_id?: string }).conversa_id)) agendar()
    },
    { eventos: ['INSERT', 'UPDATE'] },
  )
  useRealtime('leads', (p) => {
    const id = p.eventType === 'DELETE' ? (p.old as { id?: string }).id : (p.new as { id?: string }).id
    if (conhecida('lead_id', id)) agendar()
  })
  useRealtime('lead_tags', (p) => {
    const leadId = p.eventType === 'DELETE' ? (p.old as { lead_id?: string }).lead_id : (p.new as { lead_id?: string }).lead_id
    if (!leadId || conhecida('lead_id', leadId)) agendar()
  })
}

export type ConversaDetalhe = Conversa & {
  /** Atendimento atual (`conversas.atendimento_id`), para o `#N` do cabeçalho. */
  atendimento?: { numero: number } | null
  lead: {
    id: string
    nome: string | null
    telefone: string
    foto_path: string | null
    etapa_id?: string | null
    aniversario_dia?: number | null
    aniversario_mes?: number | null
  }
}

export function useConversa(conversaId: string | undefined) {
  const qc = useQueryClient()
  const consulta = useQuery({
    queryKey: ['conversa', conversaId],
    enabled: Boolean(conversaId),
    // Sempre busca ao abrir (inclusive na troca de conversa com o cache fresco): naoLidasAtuais só devolve o número
    // depois dessa busca, e a marcação de lida e o separador dependem dele.
    staleTime: 0,
    queryFn: async (): Promise<ConversaDetalhe | null> => {
      const { data, error } = await supabase
        .from('conversas')
        .select(
          '*, atendimento:atendimentos!conversas_atendimento_fk(numero), lead:leads!inner(id, nome, telefone, foto_path, etapa_id, aniversario_dia, aniversario_mes)',
        )
        .eq('id', conversaId!)
        .maybeSingle()
      if (error) throw error
      return data as ConversaDetalhe | null
    },
  })

  useRealtime(
    'conversas',
    (p) => {
      if (p.eventType !== 'UPDATE') return
      const nova = p.new as Conversa
      const atual = qc.getQueryData<ConversaDetalhe | null>(['conversa', conversaId])
      qc.setQueryData<ConversaDetalhe | null>(['conversa', conversaId], (c) => (c ? { ...c, ...nova } : c))
      // Atendimento novo (reabrir, lead escreveu depois de finalizada): o número `#N` vem de outra tabela.
      if (atual && 'atendimento_id' in nova && nova.atendimento_id !== atual.atendimento_id) {
        void qc.invalidateQueries({ queryKey: ['conversa', conversaId] })
      }
    },
    {
      filtro: `id=eq.${conversaId}`,
      ativo: Boolean(conversaId),
      eventos: ['UPDATE'],
      aoReconectar: () => void qc.invalidateQueries({ queryKey: ['conversa', conversaId] }),
    },
  )
  useRealtime(
    'leads',
    (p) => {
      if (p.eventType !== 'UPDATE') return
      const novo = p.new as {
        nome: string | null
        foto_path?: string | null
        etapa_id?: string | null
        aniversario_dia?: number | null
        aniversario_mes?: number | null
      }
      qc.setQueryData<ConversaDetalhe | null>(['conversa', conversaId], (c) =>
        c
          ? {
              ...c,
              lead: {
                ...c.lead,
                nome: novo.nome,
                foto_path: 'foto_path' in novo ? (novo.foto_path ?? null) : c.lead.foto_path,
                // Etapa movida por outra pessoa ou automação: o chip do cabeçalho acompanha.
                etapa_id: 'etapa_id' in novo ? (novo.etapa_id ?? null) : c.lead.etapa_id,
                aniversario_dia: 'aniversario_dia' in novo ? (novo.aniversario_dia ?? null) : c.lead.aniversario_dia,
                aniversario_mes: 'aniversario_mes' in novo ? (novo.aniversario_mes ?? null) : c.lead.aniversario_mes,
              },
            }
          : c,
      )
    },
    { filtro: `id=eq.${consulta.data?.lead_id}`, ativo: Boolean(consulta.data?.lead_id), eventos: ['UPDATE'] },
  )
  return consulta
}

/**
 * `nao_lidas` da conversa aberta, só depois da busca que a abertura dispara. Ao voltar para uma conversa
 * com o cache vivo, o valor guardado é de quando se saiu dela (e as mensagens também): `undefined` até lá.
 */
export function naoLidasAtuais(
  consulta: Pick<UseQueryResult<ConversaDetalhe | null>, 'data' | 'isFetchedAfterMount' | 'isFetching'>,
): number | undefined {
  return consulta.data && consulta.isFetchedAfterMount && !consulta.isFetching ? consulta.data.nao_lidas : undefined
}

export function useInvalidarConversa() {
  const qc = useQueryClient()
  return (conversaId: string) => {
    void qc.invalidateQueries({ queryKey: ['conversa', conversaId] })
    invalidarListaConversas(qc)
  }
}

/**
 * Erro em Assumir/Transferir. 409 (outro assumiu antes) e 404 (deixou de ser visível) recarregam a
 * conversa e a lista: se ela sumiu, `useConversa` vira `null` e a tela mostra "Conversa indisponível".
 */
export function conversaMudouNoServidor(erro: unknown): boolean {
  return erro instanceof ApiError && (erro.status === 409 || erro.status === 404)
}

function useAoFalharNaConversa() {
  const invalidar = useInvalidarConversa()
  return (erro: unknown, conversaId: string) => {
    avisarErro(erro)
    if (conversaMudouNoServidor(erro)) invalidar(conversaId)
  }
}

/** Zera `nao_lidas` da conversa no detalhe e em todas as listas carregadas. */
function zerarNaoLidasNoCache(qc: QueryClient, conversaId: string) {
  qc.setQueryData<ConversaDetalhe | null>(['conversa', conversaId], (c) => (c ? { ...c, nao_lidas: 0 } : c))
  qc.setQueriesData<InfiniteData<ConversaItem[]>>({ queryKey: ['conversas'] }, (d) =>
    d ? { ...d, pages: d.pages.map((p) => p.map((c) => (c.id === conversaId ? { ...c, nao_lidas: 0 } : c))) } : d,
  )
}

/** A conversa aparece com não lidas em algum cache (detalhe ou lista)? */
function temNaoLidasNoCache(qc: QueryClient, conversaId: string): boolean {
  if ((qc.getQueryData<ConversaDetalhe | null>(['conversa', conversaId])?.nao_lidas ?? 0) > 0) return true
  return qc
    .getQueriesData<InfiniteData<ConversaItem[]>>({ queryKey: ['conversas'] })
    .some(([, d]) => d?.pages.some((p) => p.some((c) => c.id === conversaId && c.nao_lidas > 0)))
}

/**
 * Marca como lida sem esperar a API: zera na hora a conversa (detalhe e listas) e tira uma do contador de não lidas;
 * o POST segue em segundo plano. Se falhar, recarrega do servidor e volta o valor real.
 */
export function useMarcarLida() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (conversaId: string) => api.post(`/api/conversas/${conversaId}/lida`),
    onMutate: (conversaId) => {
      if (temNaoLidasNoCache(qc, conversaId)) {
        qc.setQueryData<number>(CHAVE_NAO_LIDAS, (n) => (n === undefined ? n : Math.max(0, n - 1)))
      }
      zerarNaoLidasNoCache(qc, conversaId)
    },
    onSuccess: (_d, conversaId) => {
      void qc.invalidateQueries({ queryKey: CHAVE_NAO_LIDAS })
      // Uma recarga que saiu antes do POST pode ter trazido o valor antigo de volta.
      zerarNaoLidasNoCache(qc, conversaId)
    },
    onError: (_e, conversaId) => {
      void qc.invalidateQueries({ queryKey: ['conversa', conversaId] })
      void qc.invalidateQueries({ queryKey: ['conversas'] })
      void qc.invalidateQueries({ queryKey: CHAVE_NAO_LIDAS })
    },
  })
}

export function useAssumir() {
  const invalidar = useInvalidarConversa()
  const aoFalhar = useAoFalharNaConversa()
  return useMutation({
    mutationFn: (conversaId: string) => api.post(`/api/conversas/${conversaId}/assumir`),
    onSuccess: (_d, id) => invalidar(id),
    onError: (e, id) => aoFalhar(e, id),
  })
}

/** Para quem o próprio usuário transferiu a conversa por último (lido por `useAssumidaPorOutro`). */
export const chaveTransferidaPorMim = (conversaId: string): QueryKey => ['transferida-por-mim', conversaId]

export function useTransferir() {
  const qc = useQueryClient()
  const invalidar = useInvalidarConversa()
  const aoFalhar = useAoFalharNaConversa()
  return useMutation({
    mutationFn: ({ conversaId, usuarioId }: { conversaId: string; usuarioId: string }) =>
      api.post(`/api/conversas/${conversaId}/transferir`, { usuarioId }),
    // Antes da resposta: o UPDATE do Realtime pode chegar primeiro e não deve virar "assumida por outra pessoa".
    onMutate: (v) => {
      qc.setQueryData(chaveTransferidaPorMim(v.conversaId), v.usuarioId)
    },
    onSuccess: (_d, v) => invalidar(v.conversaId),
    onError: (e, v) => {
      qc.setQueryData(chaveTransferidaPorMim(v.conversaId), null)
      aoFalhar(e, v.conversaId)
    },
  })
}

/**
 * Ids das conversas da aba com os filtros e o escopo da lista (as mais recentes primeiro), até `limite`.
 * `soNaoLidas`: só as que têm não lidas. `soFinalizaveis`: só as abertas ou em espera ("Com falha" mistura
 * finalizadas, que o "Finalizar todas" não conta nem envia).
 */
export async function idsDaAba(
  qc: QueryClient,
  filtros: FiltrosInbox,
  usuarioId: string,
  { limite, soNaoLidas = false, soFinalizaveis = false }: { limite: number; soNaoLidas?: boolean; soFinalizaveis?: boolean },
): Promise<string[]> {
  const documentoLeadId = await leadIdPorDocumento(qc, filtros.busca)
  let q = aplicarFiltrosConversas(
    aplicarAba(supabase.from('conversas').select(selectConversas(filtros)), filtros.aba, filtros.escopo, usuarioId),
    filtros,
    documentoLeadId,
  )
  if (soNaoLidas) q = q.gt('nao_lidas', 0)
  if (soFinalizaveis) q = q.in('situacao', ['aberta', 'em_espera'])
  const { data, error } = await q
    .order('ultima_mensagem_em', { ascending: false, nullsFirst: false })
    .order('id')
    .limit(limite)
  if (error) throw error
  return (data as unknown as { id: string }[]).map((c) => c.id)
}

/** "Marcar todas como lidas": até quantas conversas por vez (uma chamada de lida por conversa). */
export const LIMITE_MARCAR_LIDAS = 200
const LIDAS_EM_PARALELO = 5

/**
 * Não há rota em massa: marca como lida cada conversa da aba (com os filtros) que tem não lidas, até
 * `LIMITE_MARCAR_LIDAS`, 5 de cada vez, pela rota de lida de sempre.
 */
export function useMarcarTodasLidas(filtros: FiltrosInbox, usuarioId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<number> => {
      const ids = await idsDaAba(qc, filtros, usuarioId, { limite: LIMITE_MARCAR_LIDAS, soNaoLidas: true })
      let feitas = 0
      for (let i = 0; i < ids.length; i += LIDAS_EM_PARALELO) {
        const lote = ids.slice(i, i + LIDAS_EM_PARALELO)
        const r = await Promise.allSettled(lote.map((id) => api.post(`/api/conversas/${id}/lida`)))
        feitas += r.filter((x) => x.status === 'fulfilled').length
        for (const id of lote) zerarNaoLidasNoCache(qc, id)
      }
      return feitas
    },
    onSettled: () => {
      invalidarListaConversas(qc)
      void qc.invalidateQueries({ queryKey: CHAVE_NAO_LIDAS })
    },
    onError: avisarErro,
  })
}
