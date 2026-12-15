import { useEffect, useMemo, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import { useMapaMembros } from '../config/hooks'
import { criarLimitador } from '../alertas/regra-som'
import { prepararSom, tocarPlim } from '../alertas/som'
import type { Mencionavel } from './mencoes'
import type { MencaoRecente, NotaInterna, RespostaNota } from './tipos'

/** Notas por conversa: no máximo isso por consulta (são poucas; a linha do tempo filtra pelas mensagens carregadas). */
export const LIMITE_NOTAS = 500
/** Menções no sino. */
export const LIMITE_MENCOES = 30

const chaveNotas = (conversaId: string) => ['notas', conversaId] as const
export const CHAVE_MENCOES = ['mencoes'] as const
const chaveRecentes = [...CHAVE_MENCOES, 'recentes'] as const
const chaveNaoLidas = [...CHAVE_MENCOES, 'nao-lidas'] as const

/** Acrescenta a nota ao cache sem repetir (o Realtime e a resposta do POST trazem a mesma linha). */
export function juntarNota(lista: NotaInterna[] | undefined, nota: NotaInterna): NotaInterna[] {
  const atual = lista ?? []
  if (atual.some((n) => n.id === nota.id)) return atual
  return [...atual, nota].sort((a, b) => Date.parse(a.criado_em) - Date.parse(b.criado_em))
}

/**
 * Notas internas da conversa (RLS: mesma regra de `mensagens`), em ordem cronológica. Passando do limite, ficam as
 * mais recentes: busca do fim (desc + limit) e inverte aqui.
 */
export function useNotas(conversaId: string) {
  return useQuery({
    queryKey: chaveNotas(conversaId),
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from('notas_internas')
        .select('*')
        .eq('conversa_id', conversaId)
        .order('criado_em', { ascending: false })
        .order('id', { ascending: false })
        .limit(LIMITE_NOTAS)
        .abortSignal(signal)
      if (error) throw error
      return data.reverse()
    },
    staleTime: Infinity,
    refetchOnMount: 'always',
  })
}

/** INSERT de `notas_internas` da conversa aberta (Realtime, filtrado pela RLS). */
export function useNotasTempoReal(conversaId: string) {
  const qc = useQueryClient()
  useRealtime(
    'notas_internas',
    (p) => {
      if (p.eventType !== 'INSERT') return
      qc.setQueryData<NotaInterna[]>(chaveNotas(conversaId), (d) => juntarNota(d, p.new as NotaInterna))
    },
    {
      filtro: `conversa_id=eq.${conversaId}`,
      eventos: ['INSERT'],
      aoReconectar: () => void qc.invalidateQueries({ queryKey: chaveNotas(conversaId) }),
    },
  )
}

/** `POST /api/conversas/:id/notas`. A nota entra no cache na resposta (o Realtime pode chegar antes ou depois). */
export function useEnviarNota(conversaId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { texto: string; mencoes: string[] }) => api.post<RespostaNota>(`/api/conversas/${conversaId}/notas`, v),
    onSuccess: (r) => {
      qc.setQueryData<NotaInterna[]>(chaveNotas(conversaId), (d) => juntarNota(d, r.nota))
    },
  })
}

/**
 * Quem pode ser mencionado nesta conversa (a API diz quem vê a conversa), com nome e foto de `membros`.
 * Sem o próprio usuário. Só busca com `ativo` (modo nota ligado).
 */
export function useMencionaveis(conversaId: string, euId: string, ativo: boolean): Mencionavel[] {
  const membros = useMapaMembros()
  const { data } = useQuery({
    queryKey: ['mencionaveis', conversaId],
    queryFn: ({ signal }) => api.get<{ usuarioIds: string[] }>(`/api/conversas/${conversaId}/mencionaveis`, signal),
    enabled: ativo,
    staleTime: 60_000,
  })
  return useMemo(() => {
    const lista: Mencionavel[] = []
    for (const id of data?.usuarioIds ?? []) {
      if (id === euId) continue
      const m = membros.get(id)
      if (m) lista.push({ usuario_id: m.usuario_id, nome: m.nome, foto_path: m.foto_path })
    }
    return lista
  }, [data, membros, euId])
}

/** Menções recentes do usuário (RLS: só as próprias, de conversas que ele vê), mais novas primeiro. */
export function useMencoesRecentes(ativo = true) {
  return useQuery({
    queryKey: chaveRecentes,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from('nota_mencoes')
        .select(
          'nota_id, conversa_id, criado_em, lida_em, nota:notas_internas!nota_mencoes_nota_id_conta_id_fkey(id, autor_id, texto, mencoes), conversa:conversas!nota_mencoes_conversa_id_conta_id_fkey(id, lead:leads!inner(nome, telefone))',
        )
        .order('criado_em', { ascending: false })
        .limit(LIMITE_MENCOES)
        .abortSignal(signal)
      if (error) throw error
      return data as unknown as MencaoRecente[]
    },
    enabled: ativo,
  })
}

/** Conversas com menção não lida (uma linha por menção; o `Set` junta). */
function useMencoesNaoLidas() {
  return useQuery({
    queryKey: chaveNaoLidas,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from('nota_mencoes')
        .select('nota_id, conversa_id')
        .is('lida_em', null)
        .limit(1000)
        .abortSignal(signal)
      if (error) throw error
      return data
    },
  })
}

/** Total de menções não lidas (contador do sino). */
export function useTotalMencoesNaoLidas(): number {
  return useMencoesNaoLidas().data?.length ?? 0
}

const VAZIO: ReadonlySet<string> = new Set()

/**
 * Ids das conversas com menção não lida para o usuário atual. Fica em dia pelo Realtime assinado uma vez no
 * `AppLayout` (`useMencoesTempoReal`): pode ser usado em cada item da lista sem abrir canal por item.
 */
export function useConversasComMencao(): ReadonlySet<string> {
  const { data } = useMencoesNaoLidas()
  return useMemo(() => (data?.length ? new Set(data.map((m) => m.conversa_id)) : VAZIO), [data])
}

/**
 * Realtime de `nota_mencoes` (a RLS só entrega as do usuário): atualiza o sino e a lista e toca o plim no INSERT
 * com a mesma regra das mensagens (aba oculta ou outra conversa que não a aberta; no máximo um a cada 3 s).
 */
export function useMencoesTempoReal({
  usuarioId,
  som,
  conversaAberta,
  ativo = true,
  tocar = tocarPlim,
}: {
  usuarioId: string
  som: boolean
  conversaAberta: string | null | undefined
  /** Sem `mensagens.ver` não há menção a receber: não assina. */
  ativo?: boolean
  tocar?: () => boolean | void
}) {
  const qc = useQueryClient()
  const limitador = useRef<(() => boolean) | null>(null)
  useEffect(() => prepararSom(), [])
  const atualizar = () => void qc.invalidateQueries({ queryKey: CHAVE_MENCOES })
  useRealtime(
    'nota_mencoes',
    (p) => {
      atualizar()
      if (p.eventType !== 'INSERT' || !som) return
      const nova = p.new as { usuario_id?: string; conversa_id?: string }
      if (nova.usuario_id && nova.usuario_id !== usuarioId) return
      const abaOculta = typeof document !== 'undefined' && document.hidden
      if (!abaOculta && nova.conversa_id === conversaAberta) return
      limitador.current ??= criarLimitador()
      if (limitador.current()) tocar()
    },
    { filtro: `usuario_id=eq.${usuarioId}`, eventos: ['INSERT', 'UPDATE'], aoReconectar: atualizar, ativo },
  )
}

/**
 * Menções da conversa no `POST /lida` (que também as marca): `otimista` tira a conversa do sino na hora, antes da
 * resposta; `confirmar` recarrega do servidor quando a chamada termina (deu certo ou não: no erro, a menção volta).
 */
export function useAoMarcarMencoesLidas() {
  const qc = useQueryClient()
  return useMemo(
    () => ({
      otimista: (conversaId: string) => {
        qc.setQueryData<{ nota_id: string; conversa_id: string }[]>(chaveNaoLidas, (d) =>
          d?.filter((m) => m.conversa_id !== conversaId),
        )
      },
      confirmar: () => void qc.invalidateQueries({ queryKey: CHAVE_MENCOES }),
    }),
    [qc],
  )
}
