import { useId, useMemo, useState, type ReactNode } from 'react'
import { AlertCircle, Briefcase, Check, CheckCheck, Clock, Download, FileText, RotateCw, Smartphone, Star } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { horaCurta, rotuloArquivo } from '@/lib/formato'
import type { MensagemStatus } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { primeiraDoGrupo as ehPrimeira, ultimaDoGrupo as ehUltima, type PosicaoGrupo } from './agrupamento'
import type { RotuloAutor } from './autoria'
import { formatarWhatsApp } from './formatar-whatsapp'
import type { ReacoesMensagem } from './hooks-reacoes'
import { BotaoReagir, ChipsReacoes } from './Reacoes'
import { BlocoCitado, BotaoResponder } from './BlocoCitado'
import { MenuToqueBolha } from './MenuToqueBolha'
import { juntarHandlers, usePressionarLongo } from './pressionar-longo'
import { useContextoCitacao, useDeslizarParaResponder } from './citacao'
import { baixarMidia, type MensagemVista } from './hooks-mensagens'
import { useMidia } from './use-midia'
import {
  AvisoVisualizacaoUnica,
  CartaoContato,
  CartaoEnquete,
  CartaoLocalizacao,
  ConteudoFigurinha,
  MensagemChamada,
} from './BolhasTipos'
import { PlayerAudio, type AutorAudio } from './PlayerAudio'
import { lerTipoOriginal } from './tipos-mensagem'
import { Transcricao } from '../ia/Transcricao'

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
    <>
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
      <Transcricao m={m} />
    </>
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

/**
 * Hora, origem, "editada" e tique no canto da bolha. Com o texto anterior guardado, "editada" é um botão que
 * expande e recolhe o texto de antes (como o "Ver original" da apagada); no toque o alvo tem 44 px.
 */
function Meta({
  m,
  saida,
  anterior,
  autoria,
}: {
  m: MensagemVista
  saida: boolean
  anterior?: { aberto: boolean; alternar: () => void; id: string }
  /** Autor na última bolha do bloco: "Ana · 14:32 ✓✓". */
  autoria?: RotuloAutor | null
}) {
  const editada = Boolean(m.editada_em) && !m.apagada_em
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] leading-none text-bolha-meta">
      {autoria ? (
        <span className="max-w-40 truncate font-medium" data-testid="autor-bolha" data-autor={autoria.tipo}>
          {autoria.texto}
          <span aria-hidden> ·</span>
        </span>
      ) : null}
      {m.origem === 'celular' && !autoria ? (
        <span className="inline-flex items-center" title="Enviada pelo celular">
          <Smartphone className="size-3" aria-hidden />
          <span className="sr-only">pelo celular</span>
        </span>
      ) : null}
      {editada && m.texto_anterior && anterior ? (
        <button
          type="button"
          onClick={anterior.alternar}
          aria-expanded={anterior.aberto}
          aria-controls={anterior.id}
          aria-label={anterior.aberto ? 'Mensagem editada. Ocultar o texto anterior' : 'Mensagem editada. Ver o texto anterior'}
          title={anterior.aberto ? 'Ocultar o texto anterior' : 'Ver o texto anterior'}
          data-testid="editada"
          className="relative rounded-[4px] italic underline decoration-dotted underline-offset-2 hover:text-texto-2 focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:after:absolute pointer-coarse:after:left-1/2 pointer-coarse:after:top-1/2 pointer-coarse:after:size-11 pointer-coarse:after:-translate-x-1/2 pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']"
        >
          editada
        </button>
      ) : editada ? (
        <span className="italic" title="Mensagem editada" data-testid="editada">
          editada
        </span>
      ) : null}
      <time dateTime={m.criado_em}>{horaCurta(m.criado_em)}</time>
      {saida ? <IconeStatus status={m.status} /> : null}
    </span>
  )
}

/** Largura reservada no fim do texto para a hora não cobrir a última linha (como no WhatsApp). */
function espacoMeta(m: MensagemVista, saida: boolean, autoria?: RotuloAutor | null): string {
  let px = 40
  if (saida) px += 18
  if (autoria) px += Math.min(160, autoria.texto.length * 6.5) + 10
  else if (m.origem === 'celular') px += 16
  if (m.editada_em && !m.apagada_em) px += 40
  return `${px}px`
}

/** Tipos com cartão próprio dentro da bolha (sem mídia baixada). */
const TIPOS_CARTAO = new Set(['localizacao', 'contato', 'enquete', 'visualizacao_unica'])
const TIPOS_MIDIA = new Set(['imagem', 'video', 'audio', 'documento'])

/** Estrela de favoritar figurinha, ao lado dos botões de reagir e responder (hover e foco; no toque fica no menu). */
function BotaoFavoritar({ saida, favorita, aoFavoritar }: { saida: boolean; favorita: boolean; aoFavoritar: () => void }) {
  const rotulo = favorita ? 'Remover das favoritas' : 'Favoritar figurinha'
  return (
    <button
      type="button"
      onClick={aoFavoritar}
      aria-label={rotulo}
      aria-pressed={favorita}
      title={rotulo}
      className={cn(
        'absolute top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-superficie/90 text-texto-3 opacity-0 shadow-bolha hover:text-texto focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-foco group-hover:opacity-100 max-md:hidden pointer-coarse:hidden',
        saida ? 'right-full mr-[82px]' : 'left-full ml-[82px]',
        favorita && 'text-aviso',
      )}
    >
      <Star className={cn('size-4', favorita && 'fill-current')} aria-hidden />
    </button>
  )
}

/** "Salvar no negócio" ao lado dos botões de reagir e responder (hover e foco; no toque fica no menu). */
function BotaoSalvarNegocio({ saida, aoSalvar }: { saida: boolean; aoSalvar: () => void }) {
  return (
    <button
      type="button"
      onClick={aoSalvar}
      aria-label="Salvar no negócio"
      title="Salvar no negócio"
      className={cn(
        'absolute top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full bg-superficie/90 text-texto-3 opacity-0 shadow-bolha hover:text-texto focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-foco group-hover:opacity-100 max-md:hidden pointer-coarse:hidden',
        saida ? 'right-full mr-[82px]' : 'left-full ml-[82px]',
      )}
    >
      <Briefcase className="size-4" aria-hidden />
    </button>
  )
}

/** Mídia que pode ir para o negócio (o bucket aceita documento e imagem; a API confere o formato). */
const TIPOS_SALVAR_NEGOCIO = new Set(['documento', 'imagem'])

export function Bolha({
  mensagem: m,
  aoReenviar,
  posicao = 'unica',
  avatar,
  reacoes,
  aoReagir,
  aoResponder,
  autor,
  autoria,
  favorita = false,
  aoFavoritar,
  aoAbrirContato,
  aoSalvarNoNegocio,
}: {
  mensagem: MensagemVista
  aoReenviar?: (m: MensagemVista) => void
  /** Reações do lead e do CRM nesta mensagem. */
  reacoes?: ReacoesMensagem
  /** Liga o botão de reagir; `''` remove a reação do CRM. */
  aoReagir?: (emoji: string) => void
  /** Liga "Responder" (botão e deslizar para a direita no toque). */
  aoResponder?: () => void
  /**
   * Lugar no bloco seguido do mesmo autor: a primeira leva o rabinho e mais espaço acima; as do meio ficam
   * coladas, com o canto do lado do autor menos arredondado.
   */
  posicao?: PosicaoGrupo
  /**
   * Coluna da foto à direita das bolhas enviadas: o nó (foto de 28 px ou ícone) na última do bloco, `null` nas
   * outras (só o espaço). Ausente: sem coluna.
   */
  avatar?: ReactNode
  /** Lead da conversa: foto e nome no player de áudio recebido. */
  autor?: AutorAudio
  /** Quem enviou, na linha da hora (última bolha enviada do bloco). Ver `autoria.ts`. */
  autoria?: RotuloAutor | null
  /** Figurinha: está nas favoritas da empresa. */
  favorita?: boolean
  /** Figurinha: liga a estrela (hover e menu de toque). Alterna favoritar/remover. */
  aoFavoritar?: () => void
  /** Contato compartilhado: liga "Abrir conversa" (cargo com `conversas.iniciar`). */
  aoAbrirContato?: (numero: string, nome: string) => void
  /** Documento ou imagem: "Salvar no negócio" (cargo com `negocios.editar`). */
  aoSalvarNoNegocio?: () => void
}) {
  const saida = m.direcao === 'saida'
  const primeiraDoGrupo = ehPrimeira(posicao)
  const ultimaDoGrupo = ehUltima(posicao)
  const falhou = m.status === 'falhou'
  const erro = m.local?.erro ?? m.erro
  const apagada = Boolean(m.apagada_em)
  const [verOriginal, setVerOriginal] = useState(false)
  const [verAnterior, setVerAnterior] = useState(false)
  const idAnterior = useId()
  const mostraAnterior = verAnterior && Boolean(m.editada_em && m.texto_anterior) && !apagada
  const figurinha = m.tipo === 'figurinha'
  const ehMidia = TIPOS_MIDIA.has(m.tipo)
  const ehCartao = TIPOS_CARTAO.has(m.tipo)
  const midiaSemTexto = ehMidia && (!m.texto || m.tipo === 'audio')
  // Figurinha sem fundo de bolha (como no WhatsApp); apagada sempre ganha a bolha com o aviso.
  const semFundo = figurinha && !apagada
  const espaco = <span aria-hidden className="inline-block" style={{ width: espacoMeta(m, saida, saida ? autoria : null) }} />
  // Formatação por texto: o chat re-renderiza a lista a cada evento do Realtime.
  const textoFormatado = useMemo(() => formatarWhatsApp(m.texto), [m.texto])
  // Assinatura como o WhatsApp mostra o "*Nome:*": negrito, em tom discreto, na linha de cima.
  const assinatura = m.assinatura ? (
    <span className="block text-[13px] font-semibold text-texto-2" data-testid="assinatura">
      {m.assinatura}:
    </span>
  ) : null
  const semIdWhatsApp = !m.externo_id || m.id.startsWith('tmp-')
  const podeResponder = Boolean(aoResponder) && m.tipo !== 'nao_suportada' && m.tipo !== 'chamada'
  const deslize = useDeslizarParaResponder(podeResponder && !semIdWhatsApp ? aoResponder : undefined)
  // Toque longo: no toque os botões de reagir e responder ficam escondidos e as ações vão para um menu.
  const podeReagir = Boolean(aoReagir) && m.tipo !== 'nao_suportada' && m.tipo !== 'chamada'
  const podeFavoritar = figurinha && Boolean(aoFavoritar) && Boolean(m.midia_path) && !m.id.startsWith('tmp-')
  const textoCopiavel = m.tipo === 'audio' || ehCartao || figurinha || (apagada && !verOriginal) ? null : m.texto
  const podeSalvarNegocio =
    Boolean(aoSalvarNoNegocio) && TIPOS_SALVAR_NEGOCIO.has(m.tipo) && Boolean(m.midia_path) && !m.id.startsWith('tmp-') && !apagada
  const temMenuToque = podeReagir || podeResponder || podeFavoritar || podeSalvarNegocio || Boolean(textoCopiavel?.trim())
  const [menuToque, setMenuToque] = useState(false)
  const toqueLongo = usePressionarLongo(temMenuToque ? () => setMenuToque(true) : undefined)
  const handlersToque = juntarHandlers(deslize.handlers, toqueLongo)
  const destacada = useContextoCitacao()?.destacada === m.id
  const citacao = <BlocoCitado m={m} />

  if (m.tipo === 'chamada') return <MensagemChamada m={m} />

  function conteudo() {
    if (m.tipo === 'nao_suportada') {
      // Mensagens novas guardam o tipo do WhatsApp: o aviso genérico ganha o nome amigável quando ele é conhecido.
      const original = lerTipoOriginal(m.dados)
      const texto = m.texto?.trim()
      const generico = !texto || texto === 'Mensagem não suportada'
      return (
        <p className="whitespace-pre-wrap break-words italic text-texto-2">
          {generico ? (original?.nome ? `Mensagem não suportada (${original.nome})` : 'Mensagem não suportada') : texto}
          {espaco}
        </p>
      )
    }
    if (m.tipo === 'texto') {
      return (
        <div className="whitespace-pre-wrap break-words">
          {citacao}
          {assinatura}
          {textoFormatado}
          {espaco}
        </div>
      )
    }
    if (figurinha) {
      return (
        <div className="flex flex-col gap-1">
          {citacao}
          <ConteudoFigurinha m={m} />
        </div>
      )
    }
    if (ehCartao) {
      return (
        <div className="flex flex-col gap-1">
          {citacao}
          {m.tipo === 'localizacao' ? (
            <CartaoLocalizacao m={m} />
          ) : m.tipo === 'contato' ? (
            <CartaoContato m={m} aoAbrirConversa={aoAbrirContato} />
          ) : m.tipo === 'enquete' ? (
            <CartaoEnquete m={m} />
          ) : (
            <AvisoVisualizacaoUnica m={m} />
          )}
          <span aria-hidden className="block h-3" />
        </div>
      )
    }
    return (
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
    )
  }

  /** Apagada pelo cliente: o aviso; a equipe pode expandir o original (conteúdo e mídia continuam guardados). */
  function conteudoApagada() {
    return (
      <div className={cn('flex flex-col gap-1', (ehMidia || ehCartao || figurinha) && 'px-1 pt-0.5')}>
        <p className="whitespace-pre-wrap break-words italic text-texto-2" data-testid="apagada">
          🚫 Mensagem apagada
          <button
            type="button"
            onClick={() => setVerOriginal((v) => !v)}
            aria-expanded={verOriginal}
            className="ml-2 inline-flex h-6 items-center rounded-[6px] px-1 text-[12px] font-semibold not-italic text-primaria-texto hover:bg-texto/5 focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:h-11"
          >
            {verOriginal ? 'Ocultar original' : 'Ver original'}
          </button>
          {verOriginal ? null : espaco}
        </p>
        {verOriginal ? (
          <div className="rounded-[6px] border border-dashed border-borda-forte p-1" aria-label="Conteúdo original">
            {conteudo()}
          </div>
        ) : null}
      </div>
    )
  }

  const meta = (
    <span
      className={cn(
        'absolute bottom-1 right-2',
        semFundo && 'rounded-full bg-chat-pilula px-1.5 py-0.5 shadow-bolha',
        !apagada && midiaSemTexto && (m.tipo === 'imagem' || m.tipo === 'video') && 'rounded-full bg-bolha-entrada/85 px-1.5 py-0.5',
        !apagada && midiaSemTexto && m.tipo !== 'imagem' && m.tipo !== 'video' && 'static mt-0.5 flex justify-end px-1',
        apagada && verOriginal && 'static mt-0.5 flex justify-end px-1',
        mostraAnterior && 'static mt-0.5 flex justify-end px-1',
      )}
    >
      <Meta
        m={m}
        saida={saida}
        autoria={saida && !semFundo ? autoria : null}
        anterior={{ aberto: mostraAnterior, alternar: () => setVerAnterior((v) => !v), id: idAnterior }}
      />
    </span>
  )

  /** Editada no celular: o texto de antes, expandido pelo botão "editada". */
  const textoAnterior = mostraAnterior ? (
    <div
      id={idAnterior}
      className="mt-1 rounded-[6px] border border-dashed border-borda-forte px-1.5 py-1"
      data-testid="texto-anterior"
    >
      <span className="block text-[11px] font-medium text-texto-3">Antes da edição</span>
      <p className="whitespace-pre-wrap break-words text-[13px] text-texto-2">{m.texto_anterior}</p>
    </div>
  ) : null

  return (
    <div
      data-mensagem-id={m.id}
      data-destacada={destacada || undefined}
      className={cn(
        'flex w-full rounded-ui transition-colors duration-700',
        saida ? 'justify-end' : 'justify-start',
        avatar !== undefined && 'items-end gap-1.5',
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
          favorita={favorita}
          aoFavoritar={podeFavoritar ? aoFavoritar : undefined}
          aoSalvarNoNegocio={podeSalvarNegocio ? aoSalvarNoNegocio : undefined}
        >
          <div
            className={cn(
              'relative max-w-full rounded-ui text-[14.2px] leading-[19px] text-texto pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]',
              menuToque && 'ring-2 ring-primaria/40',
              semFundo
                ? 'p-0'
                : [
                    'shadow-bolha',
                    saida ? 'bg-bolha-saida' : 'bg-bolha-entrada',
                    primeiraDoGrupo && (saida ? 'rabo-saida rounded-tr-none' : 'rabo-entrada rounded-tl-none'),
                    // Bloco: o canto do lado do autor fica quase reto entre bolhas coladas.
                    !primeiraDoGrupo && (saida ? 'rounded-tr-[4px]' : 'rounded-tl-[4px]'),
                    !ultimaDoGrupo && (saida ? 'rounded-br-[4px]' : 'rounded-bl-[4px]'),
                    (ehMidia || ehCartao) && !apagada ? 'p-1' : 'px-2 pb-1.5 pt-1.5',
                  ],
              falhou && 'ring-1 ring-perigo/50',
            )}
            data-tipo={m.tipo}
          >
            {apagada ? conteudoApagada() : conteudo()}
            {textoAnterior}
            {meta}
            {podeReagir && aoReagir ? (
              <BotaoReagir saida={saida} atual={reacoes?.usuario?.emoji} desabilitado={semIdWhatsApp} aoReagir={aoReagir} />
            ) : null}
            {podeResponder ? <BotaoResponder saida={saida} desabilitado={semIdWhatsApp} aoResponder={aoResponder!} /> : null}
            {podeFavoritar ? <BotaoFavoritar saida={saida} favorita={favorita} aoFavoritar={aoFavoritar!} /> : null}
            {podeSalvarNegocio ? <BotaoSalvarNegocio saida={saida} aoSalvar={aoSalvarNoNegocio!} /> : null}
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
      {avatar !== undefined ? (
        <span className="mb-0.5 flex size-7 shrink-0" data-testid={avatar ? 'coluna-avatar' : undefined}>
          {avatar}
        </span>
      ) : null}
    </div>
  )
}
