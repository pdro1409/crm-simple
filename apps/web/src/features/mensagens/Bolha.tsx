import { useCallback, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, CheckCheck, Clock, Download, FileText, RotateCw, Smartphone, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { horaCurta, rotuloArquivo } from '@/lib/formato'
import type { MensagemStatus } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import type { RotuloAutor } from './autoria'
import { formatarWhatsApp } from './formatar-whatsapp'
import type { ReacoesMensagem } from './hooks-reacoes'
import { BotaoReagir, ChipsReacoes } from './Reacoes'
import { BlocoCitado, BotaoResponder } from './BlocoCitado'
import { MenuToqueBolha } from './MenuToqueBolha'
import { juntarHandlers, usePressionarLongo } from './pressionar-longo'
import { useContextoCitacao, useDeslizarParaResponder } from './citacao'
import { baixarMidia, useMidiaUrl, type MensagemVista } from './hooks-mensagens'
import { PlayerAudio, type AutorAudio } from './PlayerAudio'

export function IconeStatus({ status }: { status: MensagemStatus }) {
  switch (status) {
    case 'pendente':
      return <Clock aria-label="Pendente" className="size-3" />
    case 'enviada':
      return <Check aria-label="Enviada" className="size-4" />
    case 'entregue':
      return <CheckCheck aria-label="Entregue" className="size-4" />
    case 'lida':
      return <CheckCheck aria-label="Lida" className="size-4 text-lida" />
    case 'falhou':
      return <AlertCircle aria-label="Falhou" className="size-3.5 text-perigo" />
    default:
      return null
  }
}

/**
 * URL assinada da mídia com renovação: se o elemento falha ao carregar (URL vencida),
 * pede uma URL nova uma vez; se a nova também falha, a mídia fica indisponível.
 */
function useMidia(path: string) {
  const url = useMidiaUrl(path)
  const renovou = useRef(false)
  const [falhou, setFalhou] = useState(false)
  const { refetch } = url
  const aoErro = useCallback(() => {
    if (renovou.current) {
      setFalhou(true)
      return
    }
    renovou.current = true
    void refetch()
  }, [refetch])
  const aoCarregar = useCallback(() => {
    renovou.current = false
  }, [])
  return { url: url.data, carregando: url.isPending, indisponivel: falhou || !url.data, aoErro, aoCarregar }
}

function MidiaImagem({ path, legenda }: { path: string; legenda: string | null }) {
  const midia = useMidia(path)
  const [aberta, setAberta] = useState(false)
  if (midia.carregando) return <Skeleton className="h-48 w-64 max-w-full" />
  if (midia.indisponivel) return <p className="px-1 py-1 text-[13px] italic text-bolha-meta">Imagem indisponível</p>
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} className="block overflow-hidden rounded-[6px]" aria-label="Abrir imagem">
        <img
          src={midia.url}
          alt={legenda ?? 'Imagem'}
          className="max-h-80 w-auto min-w-40 max-w-full rounded-[6px] object-cover"
          loading="lazy"
          onError={midia.aoErro}
          onLoad={midia.aoCarregar}
        />
      </button>
      <Dialog open={aberta} onOpenChange={setAberta}>
        <DialogContent titulo="Imagem" largura="xl">
          <img src={midia.url} alt={legenda ?? 'Imagem'} className="mx-auto max-h-[75vh] w-auto" onError={midia.aoErro} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function MidiaAudio({ m, autor }: { m: MensagemVista & { midia_path: string }; autor?: AutorAudio }) {
  const midia = useMidia(m.midia_path)
  async function baixar() {
    try {
      await baixarMidia(m.midia_path, m.midia_nome)
    } catch {
      toast.error('Não foi possível baixar o áudio.')
    }
  }
  return (
    <PlayerAudio
      id={m.id}
      src={midia.carregando ? undefined : midia.url}
      saida={m.direcao === 'saida'}
      erro={!midia.carregando && midia.indisponivel}
      aoErro={midia.aoErro}
      aoCarregar={midia.aoCarregar}
      aoBaixar={baixar}
      autor={autor}
    />
  )
}

function MidiaVideo({ path }: { path: string }) {
  const midia = useMidia(path)
  if (midia.carregando) return <Skeleton className="h-48 w-64" />
  if (midia.indisponivel) return <p className="px-1 py-1 text-[13px] italic text-bolha-meta">Vídeo indisponível</p>
  return (
    <video
      controls
      preload="metadata"
      src={midia.url}
      onError={midia.aoErro}
      onLoadedMetadata={midia.aoCarregar}
      className="max-h-72 max-w-full rounded-[6px]"
    />
  )
}

/** Documento: a URL assinada (como anexo, com o nome original) é pedida no clique, então nunca está vencida. */
function MidiaDocumento({
  path,
  nome,
  nomeOriginal,
  mime,
}: {
  path: string | null
  nome: string
  nomeOriginal: string | null
  mime: string | null
}) {
  const [baixando, setBaixando] = useState(false)
  const conteudo = (
    <>
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-perigo-suave text-perigo">
        <FileText className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{nome}</span>
        <span className="block text-[11px] text-bolha-meta">{rotuloArquivo(nomeOriginal ?? nome, mime)}</span>
      </span>
      {path ? <Download className="size-4 shrink-0 text-bolha-meta" aria-hidden /> : null}
    </>
  )
  const classe = 'flex min-h-12 w-64 max-w-full items-center gap-2.5 rounded-[6px] bg-hover/70 px-2 py-1.5'
  if (!path) return <div className={classe}>{conteudo}</div>

  async function baixar() {
    setBaixando(true)
    try {
      await baixarMidia(path!, nomeOriginal)
    } catch {
      toast.error('Não foi possível baixar o arquivo.')
    } finally {
      setBaixando(false)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void baixar()}
      disabled={baixando}
      aria-label={`Baixar ${nome}`}
      className={cn(classe, 'text-left hover:bg-hover disabled:opacity-70')}
    >
      {conteudo}
    </button>
  )
}

function ConteudoMidia({ m, autor }: { m: MensagemVista; autor?: AutorAudio }) {
  if (!m.midia_path) {
    if (m.tipo === 'documento' || m.midia_nome)
      return <MidiaDocumento path={null} nome={m.midia_nome ?? 'Arquivo'} nomeOriginal={m.midia_nome} mime={m.midia_mime} />
    return <p className="px-1 text-[13px] italic text-bolha-meta">Mídia indisponível</p>
  }
  switch (m.tipo) {
    case 'imagem':
      return <MidiaImagem path={m.midia_path} legenda={m.texto} />
    case 'audio':
      return <MidiaAudio m={{ ...m, midia_path: m.midia_path }} autor={autor} />
    case 'video':
      return <MidiaVideo path={m.midia_path} />
    default:
      return (
        <MidiaDocumento path={m.midia_path} nome={m.midia_nome ?? 'Documento'} nomeOriginal={m.midia_nome} mime={m.midia_mime} />
      )
  }
}

/** Hora, origem e tique no canto da bolha. */
function Meta({ m, saida }: { m: MensagemVista; saida: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] leading-none text-bolha-meta">
      {m.origem === 'celular' ? (
        <span className="inline-flex items-center" title="Enviada pelo celular">
          <Smartphone className="size-3" aria-hidden />
          <span className="sr-only">pelo celular</span>
        </span>
      ) : null}
      <time dateTime={m.criado_em}>{horaCurta(m.criado_em)}</time>
      {saida ? <IconeStatus status={m.status} /> : null}
    </span>
  )
}

/**
 * Quem enviou, no topo da bolha enviada (só a primeira do grupo). Mais discreto que a assinatura
 * (12 px, peso médio, sem os dois-pontos): a assinatura é o que o lead vê; isto é só interno.
 */
function AutorBolha({ autor, midia }: { autor: RotuloAutor; midia: boolean }) {
  return (
    <span
      className={cn('flex items-center gap-1 text-[12px] font-medium leading-4 text-bolha-meta', midia ? 'px-1 pb-0.5 pt-0.5' : 'mb-0.5')}
      data-testid="autor-bolha"
      data-autor={autor.tipo}
    >
      {autor.tipo === 'automacao' ? <Zap className="size-3 shrink-0" aria-hidden /> : null}
      <span className="truncate">{autor.texto}</span>
    </span>
  )
}

/** Largura reservada no fim do texto para a hora não cobrir a última linha (como no WhatsApp). */
function espacoMeta(m: MensagemVista, saida: boolean): string {
  let px = 40
  if (saida) px += 18
  if (m.origem === 'celular') px += 16
  return `${px}px`
}

export function Bolha({
  mensagem: m,
  aoReenviar,
  primeiraDoGrupo = true,
  reacoes,
  aoReagir,
  aoResponder,
  autor,
  autoria,
}: {
  mensagem: MensagemVista
  aoReenviar?: (m: MensagemVista) => void
  /** Reações do lead e do CRM nesta mensagem. */
  reacoes?: ReacoesMensagem
  /** Liga o botão de reagir; `''` remove a reação do CRM. */
  aoReagir?: (emoji: string) => void
  /** Liga "Responder" (botão e deslizar para a direita no toque). */
  aoResponder?: () => void
  /** Primeira de uma sequência do mesmo lado: leva o rabinho e mais espaço acima. */
  primeiraDoGrupo?: boolean
  /** Lead da conversa: foto e nome no player de áudio recebido. */
  autor?: AutorAudio
  /** Quem enviou (bolha enviada, primeira do grupo do mesmo autor). Ver `autoria.ts`. */
  autoria?: RotuloAutor | null
}) {
  const saida = m.direcao === 'saida'
  const falhou = m.status === 'falhou'
  const erro = m.local?.erro ?? m.erro
  const ehMidia = m.tipo !== 'texto' && m.tipo !== 'nao_suportada'
  const midiaSemTexto = ehMidia && (!m.texto || m.tipo === 'audio')
  const espaco = <span aria-hidden className="inline-block" style={{ width: espacoMeta(m, saida) }} />
  // Formatação por texto: o chat re-renderiza a lista a cada evento do Realtime.
  const textoFormatado = useMemo(() => formatarWhatsApp(m.texto), [m.texto])
  // Assinatura como o WhatsApp mostra o "*Nome:*": negrito, em tom discreto, na linha de cima.
  const assinatura = m.assinatura ? (
    <span className="block text-[13px] font-semibold text-texto-2" data-testid="assinatura">
      {m.assinatura}:
    </span>
  ) : null
  const semIdWhatsApp = !m.externo_id || m.id.startsWith('tmp-')
  const podeResponder = Boolean(aoResponder) && m.tipo !== 'nao_suportada'
  const deslize = useDeslizarParaResponder(podeResponder && !semIdWhatsApp ? aoResponder : undefined)
  // Toque longo: no toque os botões de reagir e responder ficam escondidos e as ações vão para um menu.
  const podeReagir = Boolean(aoReagir) && m.tipo !== 'nao_suportada'
  const textoCopiavel = m.tipo === 'audio' ? null : m.texto
  const temMenuToque = podeReagir || podeResponder || Boolean(textoCopiavel?.trim())
  const [menuToque, setMenuToque] = useState(false)
  const toqueLongo = usePressionarLongo(temMenuToque ? () => setMenuToque(true) : undefined)
  const handlersToque = juntarHandlers(deslize.handlers, toqueLongo)
  const destacada = useContextoCitacao()?.destacada === m.id
  const citacao = <BlocoCitado m={m} />

  return (
    <div
      data-mensagem-id={m.id}
      data-destacada={destacada || undefined}
      className={cn(
        'flex w-full rounded-ui transition-colors duration-700',
        saida ? 'justify-end' : 'justify-start',
        primeiraDoGrupo ? 'mt-2' : 'mt-0.5',
        destacada && 'bg-primaria/15 duration-150',
      )}
    >
      <div
        className={cn(
          'group relative flex flex-col',
          m.tipo === 'audio' ? 'max-w-[min(75%,36rem)]' : 'max-w-[min(65%,36rem)] max-md:max-w-[85%]',
          saida ? 'items-end' : 'items-start',
        )}
        style={deslize.estilo}
        {...handlersToque}
      >
        <MenuToqueBolha
          aberto={menuToque}
          aoMudar={setMenuToque}
          saida={saida}
          reacaoAtual={reacoes?.usuario?.emoji}
          aoReagir={podeReagir ? aoReagir : undefined}
          aoResponder={podeResponder ? aoResponder : undefined}
          texto={textoCopiavel}
          aguardandoWhatsApp={semIdWhatsApp}
        >
          <div
            className={cn(
              'relative max-w-full rounded-ui text-[14.2px] leading-[19px] text-texto shadow-bolha pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]',
              menuToque && 'ring-2 ring-primaria/40',
              saida ? 'bg-bolha-saida' : 'bg-bolha-entrada',
              primeiraDoGrupo && (saida ? 'rabo-saida rounded-tr-none' : 'rabo-entrada rounded-tl-none'),
              ehMidia ? 'p-1' : 'px-2 pb-1.5 pt-1.5',
              falhou && 'ring-1 ring-perigo/50',
            )}
          >
            {autoria && saida ? <AutorBolha autor={autoria} midia={ehMidia} /> : null}
            {m.tipo === 'nao_suportada' ? (
              <p className="whitespace-pre-wrap break-words italic text-texto-2">
                {m.texto?.trim() || 'Mensagem não suportada'}
                {espaco}
              </p>
            ) : m.tipo === 'texto' ? (
              <div className="whitespace-pre-wrap break-words">
                {citacao}
                {assinatura}
                {textoFormatado}
                {espaco}
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {citacao}
                <ConteudoMidia m={m} autor={autor} />
                {(m.texto || m.assinatura) && m.tipo !== 'audio' ? (
                  <div className="whitespace-pre-wrap break-words px-1 pb-0.5">
                    {assinatura}
                    {textoFormatado}
                    {espaco}
                  </div>
                ) : null}
              </div>
            )}
            <span
              className={cn(
                'absolute bottom-1 right-2',
                midiaSemTexto && (m.tipo === 'imagem' || m.tipo === 'video') && 'rounded-full bg-bolha-entrada/85 px-1.5 py-0.5',
                midiaSemTexto && m.tipo !== 'imagem' && m.tipo !== 'video' && 'static mt-0.5 flex justify-end px-1',
              )}
            >
              <Meta m={m} saida={saida} />
            </span>
            {podeReagir && aoReagir ? (
              <BotaoReagir saida={saida} atual={reacoes?.usuario?.emoji} desabilitado={semIdWhatsApp} aoReagir={aoReagir} />
            ) : null}
            {podeResponder ? <BotaoResponder saida={saida} desabilitado={semIdWhatsApp} aoResponder={aoResponder!} /> : null}
          </div>
        </MenuToqueBolha>
        <ChipsReacoes reacoes={reacoes} saida={saida} aoRemover={aoReagir ? () => aoReagir('') : undefined} />
        {falhou ? (
          <div className="mt-1 flex items-center gap-1 text-xs text-perigo-texto">
            <AlertCircle className="size-3.5 text-perigo" aria-hidden />
            <span className="max-w-64 truncate" title={erro ?? undefined}>
              {erro || 'Não enviada'}
            </span>
            {aoReenviar ? (
              <>
                <span aria-hidden>·</span>
                <button
                  type="button"
                  onClick={() => aoReenviar(m)}
                  className="inline-flex h-7 items-center gap-1 rounded-[6px] px-1.5 font-semibold hover:bg-perigo-suave pointer-coarse:h-11"
                >
                  <RotateCw className="size-3" aria-hidden /> Reenviar
                </button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
