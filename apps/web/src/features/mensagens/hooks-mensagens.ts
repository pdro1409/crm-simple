import {
  infiniteQueryOptions,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError, mensagemDeErro } from '@/lib/api'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import type { Mensagem, MensagemTipo } from '@/lib/tipos'
import {
  aplicarDelete,
  aplicarInsert,
  aplicarRespostaEnvio,
  aplicarUpdate,
  ehLinhaMensagem,
  ehTemporaria,
  existe,
  filtroCursor,
  inserirNoTopo,
  substituir,
  type CacheMensagens,
  type CursorMensagens,
  type MensagemVista,
  type PaginaMensagens,
} from './reconciliar-mensagens'

export { achatarMensagens, type MensagemVista } from './reconciliar-mensagens'

export const TAMANHO_PAGINA_MENSAGENS = 50

const chave = (conversaId: string) => ['mensagens', conversaId] as const

/** Consulta paginada das mensagens da conversa (mais novas primeiro). */
export function opcoesMensagens(conversaId: string) {
  return infiniteQueryOptions({
    queryKey: chave(conversaId),
    initialPageParam: null as CursorMensagens | null,
    queryFn: async ({ pageParam, signal, client }): Promise<PaginaMensagens> => {
      let q = supabase.from('mensagens').select('*').eq('conversa_id', conversaId)
      if (pageParam) q = q.or(filtroCursor(pageParam))
      const { data, error } = await q
        .order('criado_em', { ascending: false })
        .order('id', { ascending: false })
        .limit(TAMANHO_PAGINA_MENSAGENS)
        .abortSignal(signal)
      if (error) throw error
      const ultima = data[data.length - 1]
      // A busca não conhece as bolhas otimistas (`tmp-…`): as que estão no cache agora seguem no topo
      // até a API ou o Realtime trocá-las (`aplicarRespostaEnvio` e `aplicarInsert` casam com a linha real).
      const temporarias = pageParam ? [] : temporariasNoCache(client.getQueryData<CacheMensagens>(chave(conversaId)))
      return {
        itens: [...temporarias, ...data],
        proximo:
          data.length === TAMANHO_PAGINA_MENSAGENS && ultima ? { criado_em: ultima.criado_em, id: ultima.id } : null,
      }
    },
    getNextPageParam: (ultima: PaginaMensagens) => ultima.proximo ?? undefined,
    // Em dia pelo Realtime enquanto a conversa está aberta. Ao voltar para ela (cache ainda vivo, sem
    // Realtime no meio tempo), busca de novo: as mensagens recebidas com ela fechada aparecem.
    staleTime: Infinity,
    refetchOnMount: 'always',
  })
}

function temporariasNoCache(d: CacheMensagens | undefined): MensagemVista[] {
  return d?.pages.flatMap((p) => p.itens.filter((m) => ehTemporaria(m.id))) ?? []
}

export function useMensagens(conversaId: string) {
  return useInfiniteQuery(opcoesMensagens(conversaId))
}

/**
 * Garante o cache de mensagens da conversa antes de pôr uma bolha otimista nela (conversa recém-criada,
 * que ainda não foi aberta). Se a consulta falhar, começa com o cache vazio.
 */
export async function garantirCacheMensagens(qc: QueryClient, conversaId: string): Promise<void> {
  if (qc.getQueryData(chave(conversaId))) return
  await qc.prefetchInfiniteQuery(opcoesMensagens(conversaId))
  if (!qc.getQueryData(chave(conversaId))) {
    qc.setQueryData<CacheMensagens>(chave(conversaId), { pages: [{ itens: [], proximo: null }], pageParams: [null] })
  }
}

/**
 * Liga o Realtime de `mensagens` da conversa e reconcilia as bolhas otimistas.
 * INSERT e UPDATE vêm filtrados pela conversa. DELETE não chega com filtro (a tabela não tem
 * `replica identity full`), então tem assinatura própria sem filtro; ids fora do cache são ignorados.
 */
export function useMensagensTempoReal(conversaId: string) {
  const qc = useQueryClient()
  const ressincronizar = () => {
    void qc.invalidateQueries({ queryKey: chave(conversaId) })
    void qc.invalidateQueries({ queryKey: ['conversa', conversaId] })
    void qc.invalidateQueries({ queryKey: ['conversas'] })
  }
  useRealtime(
    'mensagens',
    (p) => {
      if (p.eventType === 'INSERT') qc.setQueryData<CacheMensagens>(chave(conversaId), (d) => aplicarInsert(d, p.new as Mensagem))
      else if (p.eventType === 'UPDATE')
        qc.setQueryData<CacheMensagens>(chave(conversaId), (d) => aplicarUpdate(d, p.new as Mensagem))
    },
    { filtro: `conversa_id=eq.${conversaId}`, eventos: ['INSERT', 'UPDATE'], aoReconectar: ressincronizar },
  )
  useRealtime(
    'mensagens',
    (p) => {
      if (p.eventType !== 'DELETE') return
      const id = (p.old as { id?: string }).id
      qc.setQueryData<CacheMensagens>(chave(conversaId), (d) => aplicarDelete(d, id))
    },
    { eventos: ['DELETE'], aoReconectar: ressincronizar },
  )
}

/** Bolha otimista da figurinha: a recente/favorita já aparece pelo caminho do bucket; o arquivo novo, pela URL local. */
function figurinhaTemporaria(
  conversaId: string,
  vars: EnvioFigurinha,
  citacao: Partial<Pick<Mensagem, 'responde_a_id' | 'citacao_externo_id' | 'citacao_previa'>>,
): MensagemVista {
  const temp = mensagemTemporaria(conversaId, 'figurinha', null, { midia_mime: 'image/webp', ...citacao })
  if (vars.midiaPath) return { ...temp, midia_path: vars.midiaPath }
  const urlLocal = vars.arquivo && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(vars.arquivo) : undefined
  return urlLocal ? { ...temp, local: { urlLocal } } : temp
}

function mensagemTemporaria(
  conversaId: string,
  tipo: MensagemTipo,
  texto: string | null,
  extra: Partial<
    Pick<Mensagem, 'midia_nome' | 'midia_mime' | 'assinatura' | 'responde_a_id' | 'citacao_externo_id' | 'citacao_previa'>
  > = {},
): MensagemVista {
  const agora = new Date().toISOString()
  return {
    id: `tmp-${crypto.randomUUID()}`,
    conta_id: '',
    conversa_id: conversaId,
    direcao: 'saida',
    origem: 'crm',
    tipo,
    texto,
    midia_path: null,
    midia_mime: null,
    midia_nome: null,
    status: 'pendente',
    externo_id: null,
    enviado_por: null,
    erro: null,
    assinatura: null,
    responde_a_id: null,
    citacao_externo_id: null,
    citacao_previa: null,
    dados: null,
    apagada_em: null,
    editada_em: null,
    texto_anterior: null,
    transcricao: null,
    transcricao_status: null,
    criado_em: agora,
    tentado_em: agora,
    ...extra,
  }
}

/**
 * A API assina pela regra da conta (`contas.assinatura_padrao`); o cliente não escolhe. `assinatura` é só o
 * nome mostrado na bolha otimista (preenchido quando a regra está ligada) enquanto a linha real não chega.
 * Áudio nunca leva assinatura.
 */
type Assinar = { assinatura?: string | null }

/**
 * Mensagem citada: `respondeA` vai para a API; `citada` (externo_id e trecho) é só para a bolha
 * otimista mostrar a citação enquanto a linha real não chega.
 */
type Responder = { respondeA?: string; citada?: { externoId: string | null; previa: string } }

/**
 * Figurinha: `arquivo` (PNG, JPG ou WebP, convertido pela API) ou `midiaPath` de uma recente ou favorita (o
 * servidor copia do bucket). Sem assinatura nem legenda.
 */
export type EnvioFigurinha = { tipo: 'figurinha'; arquivo?: File; midiaPath?: string } & Responder

export type EnvioVars =
  | ({ tipo: 'texto'; texto: string } & Assinar & Responder)
  | ({ tipo: 'imagem' | 'documento' | 'audio'; arquivo: File; legenda?: string } & Assinar & Responder)
  | EnvioFigurinha

/** Corpo do envio: JSON para texto, multipart para mídia. */
export function corpoEnvio(vars: EnvioVars): { caminho: 'mensagens' | 'midia' | 'figurinha'; corpo: unknown } {
  if (vars.tipo === 'figurinha') {
    if (vars.midiaPath) {
      return { caminho: 'figurinha', corpo: { midiaPath: vars.midiaPath, ...(vars.respondeA ? { respondeA: vars.respondeA } : {}) } }
    }
    const form = new FormData()
    if (vars.arquivo) form.append('arquivo', vars.arquivo, vars.arquivo.name)
    if (vars.respondeA) form.append('respondeA', vars.respondeA)
    return { caminho: 'figurinha', corpo: form }
  }
  if (vars.tipo === 'texto') {
    return {
      caminho: 'mensagens',
      corpo: {
        texto: vars.texto,
        ...(vars.respondeA ? { respondeA: vars.respondeA } : {}),
      },
    }
  }
  const form = new FormData()
  form.append('arquivo', vars.arquivo, vars.arquivo.name)
  form.append('tipo', vars.tipo)
  if (vars.legenda) form.append('legenda', vars.legenda)
  if (vars.respondeA) form.append('respondeA', vars.respondeA)
  return { caminho: 'midia', corpo: form }
}

function postarEnvio(conversaId: string, vars: EnvioVars): Promise<unknown> {
  const { caminho, corpo } = corpoEnvio(vars)
  return api.post(`/api/conversas/${conversaId}/${caminho}`, corpo)
}

/**
 * Envio otimista: a bolha aparece como pendente e é trocada pela linha da API ou do Realtime. Se falhar,
 * fica como "falhou" com "Tentar de novo", sem perder o texto. Não depende de componente montado: serve
 * também para a primeira mensagem de uma conversa recém-criada, enviada enquanto a tela troca de conversa.
 */
export function enviarMensagem(qc: QueryClient, conversaId: string, vars: EnvioVars): void {
  const assinatura = vars.tipo !== 'audio' && vars.tipo !== 'figurinha' && vars.assinatura ? vars.assinatura : null
  const citacao = vars.respondeA
    ? {
        responde_a_id: vars.respondeA,
        citacao_externo_id: vars.citada?.externoId ?? null,
        citacao_previa: vars.citada?.previa ?? null,
      }
    : {}
  const temp =
    vars.tipo === 'texto'
      ? mensagemTemporaria(conversaId, 'texto', vars.texto, { assinatura, ...citacao })
      : vars.tipo === 'figurinha'
        ? figurinhaTemporaria(conversaId, vars, citacao)
        : mensagemTemporaria(conversaId, vars.tipo, vars.legenda ?? null, {
          midia_nome: vars.arquivo.name,
          midia_mime: vars.arquivo.type,
          assinatura,
          ...citacao,
        })
  const tempId = temp.id
  // URL local da figurinha otimista: liberada quando a bolha temporária é trocada pela linha real ou descartada
  // (reenvio cria outra). Na falha fica, para a bolha seguir mostrando a figurinha.
  const urlLocal = temp.local?.urlLocal
  let urlLiberada = false
  const liberarUrlLocal = () => {
    if (!urlLocal || urlLiberada || typeof URL.revokeObjectURL !== 'function') return
    urlLiberada = true
    URL.revokeObjectURL(urlLocal)
  }
  qc.setQueryData<CacheMensagens>(chave(conversaId), (d) => inserirNoTopo(d, temp))
  postarEnvio(conversaId, vars).then(
    (resposta) => {
      if (ehLinhaMensagem(resposta)) {
        qc.setQueryData<CacheMensagens>(chave(conversaId), (d) => aplicarRespostaEnvio(d, tempId, resposta))
      } else {
        void qc.invalidateQueries({ queryKey: chave(conversaId) })
      }
      liberarUrlLocal()
      void qc.invalidateQueries({ queryKey: ['conversas'] })
      void qc.invalidateQueries({ queryKey: ['conversa', conversaId] })
    },
    (erro: unknown) => {
      // Conversa arquivada por outra pessoa enquanto a caixa estava aberta: avisa e recarrega (a caixa vira a faixa).
      if (erro instanceof ApiError && erro.codigo === 'conversa_arquivada') {
        toast.error(erro.message || 'Conversa arquivada. Desarquive para enviar.')
        void qc.invalidateQueries({ queryKey: ['conversa', conversaId] })
      }
      // A bolha já foi trocada (INSERT do Realtime antes do erro): a URL local não é mais mostrada.
      if (!existe(qc.getQueryData<CacheMensagens>(chave(conversaId)), tempId)) liberarUrlLocal()
      qc.setQueryData<CacheMensagens>(chave(conversaId), (d) =>
        d && existe(d, tempId)
          ? substituir(d, tempId, (m) => ({
              ...m,
              status: 'falhou',
              local: {
                ...m.local,
                erro: mensagemDeErro(erro),
                reenviar: () => {
                  qc.setQueryData<CacheMensagens>(chave(conversaId), (x) => (x ? substituir(x, tempId, () => null) : x))
                  liberarUrlLocal()
                  enviarMensagem(qc, conversaId, vars)
                },
              },
            }))
          : d,
      )
    },
  )
}

export function useEnviarMensagem(conversaId: string) {
  const qc = useQueryClient()
  return { enviar: (vars: EnvioVars) => enviarMensagem(qc, conversaId, vars) }
}

export function useReenviar(conversaId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (mensagemId: string) => api.post(`/api/mensagens/${mensagemId}/reenviar`),
    onMutate: (mensagemId) => {
      qc.setQueryData<CacheMensagens>(chave(conversaId), (d) =>
        d && existe(d, mensagemId) ? substituir(d, mensagemId, (m) => ({ ...m, status: 'pendente', erro: null })) : d,
      )
    },
    onSuccess: (resposta) => {
      if (ehLinhaMensagem(resposta)) qc.setQueryData<CacheMensagens>(chave(conversaId), (d) => aplicarUpdate(d, resposta))
    },
    onError: (e, mensagemId) => {
      qc.setQueryData<CacheMensagens>(chave(conversaId), (d) =>
        d && existe(d, mensagemId)
          ? substituir(d, mensagemId, (m) => ({ ...m, status: 'falhou', erro: mensagemDeErro(e) }))
          : d,
      )
      // Resposta fora do horário de um período que já acabou: a API explica ("O atendimento já abriu…").
      if (e instanceof ApiError && TOAST_REENVIO.has(e.codigo)) toast.error(mensagemDeErro(e))
    },
  })
}

/** Erros do reenvio que também viram toast (além do erro na bolha). */
const TOAST_REENVIO = new Set(['resposta_fora_horario_expirada'])

/** Validade da URL assinada: 1 h. É renovada a cada 50 min e quando a mídia falha ao carregar. */
const VALIDADE_URL_S = 3600
const RENOVAR_URL_MS = 50 * 60_000

/**
 * URL assinada para mídia do bucket privado.
 * `download` (nome do arquivo ou `true`) faz o Storage responder como anexo, para o navegador baixar.
 */
export async function urlAssinada(path: string, download?: string | true, validadeS = VALIDADE_URL_S): Promise<string> {
  const { data, error } = await supabase.storage
    .from('midias')
    .createSignedUrl(path, validadeS, download ? { download } : undefined)
  if (error) throw error
  return data.signedUrl
}

/** URL assinada (1 h) para exibir mídia; renovada a cada 50 min. */
export function useMidiaUrl(path: string | null) {
  return useQuery({
    queryKey: ['midia', path],
    enabled: Boolean(path),
    staleTime: RENOVAR_URL_MS,
    gcTime: 55 * 60_000,
    refetchInterval: RENOVAR_URL_MS,
    queryFn: () => urlAssinada(path!),
  })
}

/** Pede uma URL nova (como anexo) na hora do clique e dispara o download. */
export async function baixarMidia(path: string, nome: string | null): Promise<void> {
  const url = await urlAssinada(path, nome || true, 60)
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noreferrer'
  if (nome) a.download = nome
  document.body.appendChild(a)
  a.click()
  a.remove()
}
