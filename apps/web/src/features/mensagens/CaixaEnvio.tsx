import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  Bot,
  CalendarClock,
  Ellipsis,
  FileText,
  Lightbulb,
  Lock,
  MessageSquare,
  Mic,
  Plus,
  SendHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { duracao, tamanhoArquivo } from '@/lib/formato'
import { cn } from '@/lib/utils'
import { DialogoAgendar, type ValoresAgendamento } from '../agendadas/DialogoAgendar'
import { inserirNoCursor } from '../emoji/inserir-no-cursor'
import type { EscolhaFigurinha } from '../emoji/PainelFigurinhas'
import { SeletorEmoji } from '../emoji/SeletorEmoji'
import { BotaoMelhorar } from '../ia/BotaoMelhorar'
import { MODOS_MELHORAR, MSG_IA_NAO_CONFIGURADA, type IaCaixa, type ModoMelhorar } from '../ia/ia'
import { PainelSugestoes, type EstadoSugestoes } from '../ia/PainelSugestoes'
import { PreviaMelhorar } from '../ia/PreviaMelhorar'
import { ListaMencionaveis } from '../notas/ListaMencionaveis'
import {
  AVISO_NOTA,
  LIMITE_NOTA,
  filtrarMencionaveis,
  idOpcaoMencao,
  idsMencionados,
  inserirMencao,
  mencaoEmDigitacao,
  type MencaoEscolhida,
  type Mencionavel,
} from '../notas/mencoes'
import { FaixaResposta } from './BlocoCitado'
import type { Respondendo } from './citacao'
import { useGravadorAudio } from './gravador'

export type TipoArquivo = 'imagem' | 'documento' | 'audio'

const LIMITE_BYTES = 50 * 1024 * 1024
/** Legenda de mídia no WhatsApp (a API recusa acima disso). */
export const LIMITE_LEGENDA = 1024
/** A partir daqui, com anexo, o contador aparece. */
const AVISO_LEGENDA = 900

/**
 * Assinatura da conta (vem de `useAssinar`): a caixa não escolhe nada, só repassa o nome à prévia do
 * agendamento quando a regra da conta está ligada.
 */
export type AssinaturaCaixa = { ligado: boolean; nome: string | null }

export type AgendamentoCaixa = ValoresAgendamento & { anexo?: { arquivo: File; tipo: TipoArquivo } }

/**
 * Liga o alternador "Mensagem | Nota interna". No modo nota a caixa só tem texto (e emoji): sem anexo, figurinha,
 * áudio, agendamento nem citação; "@" abre a lista de `mencionaveis`.
 */
export type NotaCaixa = {
  mencionaveis: readonly Mencionavel[]
  /** `mencoes`: ids cujo "@Nome" ainda está no texto. Rejeitar devolve o texto à caixa. */
  aoEnviar: (texto: string, mencoes: string[]) => void | Promise<unknown>
  /** Avisa a troca de modo (ex.: buscar os mencionáveis só no modo nota). */
  aoMudarModo?: (nota: boolean) => void
  /**
   * Cargo com `mensagens.ver` sem `mensagens.enviar`: a caixa abre direto no modo nota, sem "Mensagem", com o aviso
   * `AVISO_SO_NOTA` acima.
   */
  soNota?: boolean
}

/**
 * Liga o botão "Executar automação" (`Bot`): popover com as automações publicadas de gatilho manual. `aoExecutar`
 * dispara nesta conversa; rejeitar mostra o erro.
 */
export type AutomacoesCaixa = {
  lista: readonly { id: string; nome: string }[]
  carregando?: boolean
  erro?: boolean
  aoExecutar: (automacaoId: string) => Promise<unknown>
}

/** Caixa trocada por uma faixa (ex.: "Conversa arquivada" + Desarquivar). */
export type BloqueioCaixa = { texto: string; acao?: ReactNode }

/** Botão-ícone fantasma da fileira de ações: 32 px no desktop, 44 px no toque. */
const classeIcone = 'rounded-full text-texto-2 [&_svg]:size-[18px]'

export const AVISO_SO_NOTA = 'Seu cargo não envia mensagens ao cliente; você pode escrever notas internas.'

export function CaixaEnvio({
  aoEnviarTexto,
  aoEnviarArquivo,
  aoAgendar,
  assinatura,
  desabilitado,
  motivoDesabilitado,
  respondendo,
  aoCancelarResposta,
  aoEnviarFigurinha,
  nota,
  ia,
  automacoes,
  bloqueio,
}: {
  /** Se devolver uma promessa que rejeita (ex.: a conversa não pôde ser criada), o texto volta para a caixa. */
  aoEnviarTexto: (texto: string) => void | Promise<unknown>
  /** `legenda`: o texto da caixa quando há anexo. Áudio vai sem legenda. */
  aoEnviarArquivo: (arquivo: File, tipo: TipoArquivo, legenda?: string) => void
  /** Liga "Agendar mensagem…" no menu do botão de enviar. Rejeitar mantém o dialog aberto com o erro. */
  aoAgendar?: (v: AgendamentoCaixa) => Promise<unknown>
  assinatura?: AssinaturaCaixa
  desabilitado?: boolean
  motivoDesabilitado?: string
  /** Mensagem citada no próximo envio (texto, mídia com legenda ou áudio). O agendamento não cita. */
  respondendo?: Respondendo | null
  /** "×" e Esc. */
  aoCancelarResposta?: () => void
  /** Liga a aba "Figurinhas" no seletor de emoji; escolher uma envia na hora (com a citação, se houver). */
  aoEnviarFigurinha?: (f: EscolhaFigurinha) => void
  /** Alternador "Mensagem | Nota interna". O modo começa em "Mensagem" (a caixa é remontada por conversa). */
  nota?: NotaCaixa
  /** Liga o ✨ (Melhorar texto) e, com `sugerir`, o copiloto. Só no modo "Mensagem". */
  ia?: IaCaixa
  /** Liga o botão de executar automação nesta conversa. Só no modo "Mensagem". */
  automacoes?: AutomacoesCaixa
  /** Troca a caixa por uma faixa com o texto e a ação (ex.: conversa arquivada). */
  bloqueio?: BloqueioCaixa
}) {
  const [texto, setTexto] = useState('')
  const [modoNota, setModoNota] = useState(false)
  const soNota = Boolean(nota?.soNota)
  const emNota = soNota || (Boolean(nota) && modoNota)
  // Texto da nota separado do da mensagem: trocar de modo nunca manda ao cliente o que era nota.
  const [textoNota, setTextoNota] = useState('')
  const [escolhidas, setEscolhidas] = useState<MencaoEscolhida[]>([])
  const [mencao, setMencao] = useState<{ inicio: number; busca: string } | null>(null)
  /** Início do "@" fechado com Esc (ou já escolhido): a lista não reabre até outro "@". */
  const [mencaoFechada, setMencaoFechada] = useState<number | null>(null)
  const [opcaoAtiva, setOpcaoAtiva] = useState(0)
  const idLista = useId()
  const [anexo, setAnexo] = useState<{ arquivo: File; tipo: TipoArquivo } | null>(null)
  const [agendando, setAgendando] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const inputArquivo = useRef<HTMLInputElement>(null)
  const gravador = useGravadorAudio()
  const finalizacaoAtual = useRef<Promise<File | null> | null>(null)
  /** Cursor a aplicar depois de inserir um emoji (o textarea só tem o valor novo após o render). */
  const cursorPendente = useRef<number | null>(null)
  /** Prévia do Melhorar: o texto da caixa só troca em "Usar". */
  const [previa, setPrevia] = useState<{ modo: ModoMelhorar; original: string; texto: string; carregando: boolean } | null>(
    null,
  )
  const [sugestoes, setSugestoes] = useState<EstadoSugestoes | null>(null)
  /** Pedido de IA mais recente: resposta de um pedido descartado ou substituído é ignorada. */
  const pedidoMelhorar = useRef(0)
  const pedidoSugestoes = useRef(0)

  useEffect(() => {
    if (gravador.erro) {
      toast.error(gravador.erro)
      gravador.limparErro()
    }
  }, [gravador])

  // Escolher "Responder" leva o foco ao campo. Com o modo nota ligado, volta para "Mensagem": a citação é de
  // mensagem ao cliente e a faixa "Respondendo a" só aparece nesse modo. O texto da nota fica guardado.
  const respondendoId = respondendo?.mensagemId
  const [respostaVista, setRespostaVista] = useState(respondendoId)
  if (respondendoId !== respostaVista) {
    setRespostaVista(respondendoId)
    if (respondendoId && modoNota && !soNota) {
      setModoNota(false)
      setMencao(null)
    }
  }
  useEffect(() => {
    if (respondendoId) area.current?.focus()
  }, [respondendoId])

  // Avisa o pai a cada troca de modo (alternador ou "Responder").
  const aoMudarModo = nota?.aoMudarModo
  const modoAvisado = useRef(false)
  useEffect(() => {
    if (modoAvisado.current === emNota) return
    modoAvisado.current = emNota
    aoMudarModo?.(emNota)
  }, [emNota, aoMudarModo])

  const valor = emNota ? textoNota : texto
  const mudarValor = emNota ? setTextoNota : setTexto

  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    // Vazio: uma linha. O `scrollHeight` contaria o placeholder quebrado num campo estreito.
    if (!valor) return
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [valor])

  useLayoutEffect(() => {
    const el = area.current
    const pos = cursorPendente.current
    if (!el || pos === null) return
    cursorPendente.current = null
    el.focus()
    el.setSelectionRange(pos, pos)
  }, [valor])

  function inserirEmoji(emoji: string) {
    const el = area.current
    const r = inserirNoCursor(valor, el?.selectionStart, el?.selectionEnd, emoji)
    cursorPendente.current = r.cursor
    mudarValor(r.texto)
  }

  function trocarModo(paraNota: boolean) {
    if (soNota || paraNota === emNota) return
    setModoNota(paraNota)
    setMencao(null)
    area.current?.focus()
  }

  // Lista de menções: só no modo nota, com "@" em digitação que não foi fechado e com alguém que case.
  const opcoesMencao =
    emNota && nota && mencao && mencao.inicio !== mencaoFechada ? filtrarMencionaveis(nota.mencionaveis, mencao.busca) : []
  const listaAberta = opcoesMencao.length > 0
  const ativa = Math.min(opcaoAtiva, Math.max(opcoesMencao.length - 1, 0))

  function lerMencao(el: HTMLTextAreaElement) {
    if (!emNota) return
    const atual = mencaoEmDigitacao(el.value, el.selectionStart ?? el.value.length)
    if (atual?.inicio !== mencao?.inicio || atual?.busca !== mencao?.busca) setOpcaoAtiva(0)
    setMencao(atual)
    // Apagou o "@" fechado: um "@" novo no mesmo lugar abre de novo.
    if (mencaoFechada !== null && el.value[mencaoFechada] !== '@') setMencaoFechada(null)
  }

  function escolherMencao(m: Mencionavel) {
    const el = area.current
    if (!mencao) return
    const cursor = el?.selectionStart ?? mencao.inicio + 1 + mencao.busca.length
    const r = inserirMencao(textoNota, mencao.inicio, cursor, m.nome)
    cursorPendente.current = r.cursor
    setTextoNota(r.texto)
    setEscolhidas((atual) => (atual.some((e) => e.id === m.usuario_id) ? atual : [...atual, { id: m.usuario_id, nome: m.nome }]))
    setMencaoFechada(mencao.inicio)
    setMencao(null)
  }

  function enviarNota() {
    if (!nota) return
    const limpo = textoNota.trim()
    if (!limpo || limpo.length > LIMITE_NOTA) return
    const antes = escolhidas
    const resultado = nota.aoEnviar(limpo, idsMencionados(limpo, escolhidas))
    setTextoNota('')
    setEscolhidas([])
    setMencao(null)
    setMencaoFechada(null)
    if (resultado)
      resultado.catch(() => {
        setTextoNota((atual) => (atual.trim() ? atual : limpo))
        setEscolhidas((atual) => (atual.length ? atual : antes))
      })
  }

  async function melhorar(modo: ModoMelhorar, original = texto.trim()) {
    if (!ia || !original) return
    const pedido = ++pedidoMelhorar.current
    setPrevia({ modo, original, texto: '', carregando: true })
    try {
      const melhorado = await ia.melhorar(original, modo)
      if (pedido === pedidoMelhorar.current) setPrevia({ modo, original, texto: melhorado, carregando: false })
    } catch (e) {
      if (pedido !== pedidoMelhorar.current) return
      setPrevia(null)
      toast.error(mensagemErroIa(e))
    }
  }

  function fecharPrevia() {
    pedidoMelhorar.current++
    setPrevia(null)
    // O campo destrava no próximo render; o foco volta para ele.
    setTimeout(() => area.current?.focus())
  }

  function usarPrevia() {
    if (!previa || previa.carregando) return
    cursorPendente.current = previa.texto.length
    setTexto(previa.texto)
    fecharPrevia()
  }

  async function pedirSugestoes() {
    if (!ia?.sugerir) return
    const pedido = ++pedidoSugestoes.current
    setSugestoes({ estado: 'carregando' })
    try {
      const lista = await ia.sugerir()
      if (pedido === pedidoSugestoes.current) setSugestoes({ estado: 'pronto', sugestoes: lista })
    } catch (e) {
      if (pedido === pedidoSugestoes.current) setSugestoes({ estado: 'erro', mensagem: mensagemErroIa(e) })
    }
  }

  function fecharSugestoes() {
    pedidoSugestoes.current++
    setSugestoes(null)
  }

  function usarSugestao(s: string) {
    cursorPendente.current = s.length
    setTexto(s)
    fecharSugestoes()
    // A sugestão substitui o texto: a prévia do Melhorar (do texto antigo) não vale mais.
    if (previa) fecharPrevia()
  }

  function enviar() {
    if (desabilitado) return
    if (emNota) {
      enviarNota()
      return
    }
    const limpo = texto.trim()
    if (anexo) {
      if (limpo.length > LIMITE_LEGENDA) return
      aoEnviarArquivo(anexo.arquivo, anexo.tipo, limpo || undefined)
      setAnexo(null)
      setTexto('')
      if (previa) fecharPrevia()
      if (sugestoes) fecharSugestoes()
      return
    }
    if (!limpo) return
    const resultado = aoEnviarTexto(limpo)
    setTexto('')
    if (previa) fecharPrevia()
    if (sugestoes) fecharSugestoes()
    if (resultado) resultado.catch(() => setTexto((atual) => (atual.trim() ? atual : limpo)))
  }

  function aoTeclar(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (listaAberta && !e.nativeEvent.isComposing) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const n = opcoesMencao.length
        setOpcaoAtiva((ativa + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
        return
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault()
        escolherMencao(opcoesMencao[ativa]!)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setMencaoFechada(mencao!.inicio)
        return
      }
    }
    if (e.key === 'Escape' && !emNota && respondendo && aoCancelarResposta) {
      e.preventDefault()
      aoCancelarResposta()
      return
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      enviar()
    }
  }

  function aoEscolherArquivo(lista: FileList | null) {
    const arquivo = lista?.[0]
    if (inputArquivo.current) inputArquivo.current.value = ''
    if (!arquivo) return
    if (arquivo.size > LIMITE_BYTES) {
      toast.error('Arquivo maior que 50 MB.')
      return
    }
    setAnexo({ arquivo, tipo: arquivo.type.startsWith('image/') ? 'imagem' : 'documento' })
    area.current?.focus()
  }

  async function enviarAudio() {
    // Clique duplo: `finalizar` devolve a mesma promise enquanto finaliza; só o primeiro clique envia.
    const finalizacao = gravador.finalizar()
    if (finalizacao === finalizacaoAtual.current) return
    finalizacaoAtual.current = finalizacao
    const arquivo = await finalizacao
    if (arquivo) aoEnviarArquivo(arquivo, 'audio')
    else toast.error('Gravação vazia.')
  }

  async function agendar(v: ValoresAgendamento) {
    await aoAgendar!({ ...v, anexo: anexo ?? undefined })
    setTexto('')
    setAnexo(null)
    if (previa) fecharPrevia()
    if (sugestoes) fecharSugestoes()
    toast.success('Mensagem agendada')
  }

  if (bloqueio) {
    return (
      <div
        role="status"
        className="flex min-h-16 flex-wrap items-center justify-center gap-x-3 gap-y-2 border-t border-borda bg-superficie-2 px-4 py-3 text-center"
        data-testid="caixa-bloqueada"
      >
        <span className="text-sm text-texto-2">{bloqueio.texto}</span>
        {bloqueio.acao}
      </div>
    )
  }

  if (gravador.estado === 'gravando') {
    return (
      <div className="flex min-h-16 items-center gap-2 border-t border-borda bg-superficie-2 px-3 py-2.5">
        <Button
          variant="fantasma"
          tamanho="icone"
          aria-label="Cancelar gravação"
          onClick={gravador.cancelar}
          className="rounded-full text-texto-2 hover:text-perigo-traco"
        >
          <Trash2 />
        </Button>
        <div
          className="flex h-11 flex-1 items-center gap-3 rounded-full bg-superficie px-4 shadow-ui"
          role="status"
          aria-live="polite"
        >
          <span aria-hidden className="size-2.5 shrink-0 animate-pulse rounded-full bg-gravando" />
          <span className="font-medium tabular-nums">{duracao(gravador.segundos)}</span>
          <span className="text-[13px] text-texto-3">Gravando</span>
          <span aria-hidden className="ml-auto hidden h-4 flex-1 items-center gap-[3px] overflow-hidden sm:flex">
            {Array.from({ length: 28 }, (_, i) => (
              <span
                key={i}
                className="w-[3px] shrink-0 animate-pulse rounded-full bg-borda-forte"
                style={{ height: `${30 + ((i * 37) % 70)}%`, animationDelay: `${(i % 7) * 120}ms` }}
              />
            ))}
          </span>
        </div>
        <Button tamanho="icone" aria-label="Enviar áudio" onClick={() => void enviarAudio()} className="size-11 rounded-full [&_svg]:size-5">
          <SendHorizontal />
        </Button>
      </div>
    )
  }

  const podeEnviar = emNota || texto.trim().length > 0 || anexo !== null
  const tamanhoLegenda = anexo ? texto.trim().length : 0
  const legendaGrande = !emNota && tamanhoLegenda > LIMITE_LEGENDA
  const mostrarContador = !emNota && anexo !== null && texto.length >= AVISO_LEGENDA
  const notaVazia = emNota && textoNota.trim().length === 0
  const notaGrande = emNota && textoNota.trim().length > LIMITE_NOTA
  const mostrarContadorNota = emNota && textoNota.length >= AVISO_NOTA
  const idContador = mostrarContador ? 'contador-legenda' : mostrarContadorNota ? 'contador-nota' : undefined
  const iaNaMensagem = ia && !emNota ? ia : null
  // "⋯" do celular: só quando há algo para pôr na folha.
  const temMaisAcoes = Boolean(automacoes || aoAgendar || iaNaMensagem)
  const previaAberta = Boolean(iaNaMensagem && previa)
  const botaoCopiloto = iaNaMensagem?.sugerir ? (
    <span className="ml-auto inline-flex" title={iaNaMensagem.configurada ? undefined : MSG_IA_NAO_CONFIGURADA}>
      <Button
        variant="fantasma"
        tamanho="sm"
        aria-expanded={sugestoes !== null}
        aria-describedby={iaNaMensagem.configurada ? undefined : 'copiloto-nao-configurado'}
        disabled={desabilitado || !iaNaMensagem.configurada}
        onClick={() => (sugestoes ? fecharSugestoes() : void pedirSugestoes())}
        className="rounded-full text-primaria-texto hover:text-primaria-texto [&_svg]:size-3.5"
      >
        <Lightbulb aria-hidden /> <span className="@max-lg:sr-only">Sugerir resposta</span>
      </Button>
      {iaNaMensagem.configurada ? null : (
        <span id="copiloto-nao-configurado" className="sr-only">
          {MSG_IA_NAO_CONFIGURADA}
        </span>
      )}
    </span>
  ) : null

  return (
    <div className={cn('@container relative border-t', emNota ? 'border-nota-borda bg-nota' : 'border-borda bg-superficie-2')}>
      {soNota ? (
        <p role="note" className="flex items-center gap-1.5 px-4 pt-2 text-xs text-nota-texto @max-lg:px-3">
          <Lock className="size-3.5 shrink-0" aria-hidden />
          {AVISO_SO_NOTA}
        </p>
      ) : nota || botaoCopiloto ? (
        <div className="flex items-center gap-2 px-3 pt-2 @max-lg:px-2">
          {nota ? (
            <div role="group" aria-label="Tipo de envio" className={cn('inline-flex rounded-full p-0.5', emNota ? 'bg-nota-borda/50' : 'bg-hover')}>
              <SegmentoModo ativo={!emNota} desabilitado={desabilitado} aoClicar={() => trocarModo(false)}>
                <MessageSquare aria-hidden /> Mensagem
              </SegmentoModo>
              <SegmentoModo ativo={emNota} desabilitado={desabilitado} aoClicar={() => trocarModo(true)} nota>
                <Lock aria-hidden /> Nota interna
              </SegmentoModo>
            </div>
          ) : null}
          {botaoCopiloto}
        </div>
      ) : null}
      {iaNaMensagem && sugestoes ? (
        <PainelSugestoes
          estado={sugestoes}
          aoEscolher={usarSugestao}
          aoGerarDeNovo={() => void pedirSugestoes()}
          aoFechar={fecharSugestoes}
        />
      ) : null}
      {iaNaMensagem && previa ? (
        <PreviaMelhorar
          modo={previa.modo}
          texto={previa.texto}
          carregando={previa.carregando}
          aoUsar={usarPrevia}
          aoTentarDeNovo={() => void melhorar(previa.modo, previa.original)}
          aoDescartar={fecharPrevia}
        />
      ) : null}
      {!emNota && respondendo && aoCancelarResposta ? (
        <FaixaResposta respondendo={respondendo} aoCancelar={aoCancelarResposta} />
      ) : null}
      {!emNota && anexo ? (
        <div className="flex items-center gap-2.5 px-3 pt-2.5" role="group" aria-label="Anexo">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-[6px] bg-superficie text-texto-2 shadow-ui">
            <FileText className="size-4" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{anexo.arquivo.name}</span>
            <span className="block text-[11px] text-texto-3">
              {anexo.tipo === 'imagem' ? 'Imagem' : 'Documento'} · {tamanhoArquivo(anexo.arquivo.size)} · a legenda é o texto abaixo
            </span>
          </span>
          <Button variant="fantasma" tamanho="icone-sm" aria-label="Remover anexo" onClick={() => setAnexo(null)}>
            <X />
          </Button>
        </div>
      ) : null}
      <div className="flex min-h-16 items-end gap-2 px-3 py-3 max-md:gap-1.5 max-md:px-2">
        <input
          ref={inputArquivo}
          type="file"
          className="hidden"
          accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
          onChange={(e) => aoEscolherArquivo(e.target.files)}
          data-testid="input-arquivo"
        />
        {/*
          Ações à esquerda, botões-ícone fantasmas de 32 px (44 px no toque): anexar, automação, agendar, IA e gravar.
          No celular (< md) ficam anexar e gravar; o resto vai para o "⋯", que abre uma folha de baixo rotulada.
          No modo nota a caixa só tem texto e emoji.
        */}
        {!emNota ? (
          <div role="group" aria-label="Ações da mensagem" className="mb-1 flex shrink-0 items-center gap-0.5 pointer-coarse:mb-0">
                          <Button
                variant="fantasma"
                tamanho="icone-sm"
                aria-label="Anexar arquivo"
                title="Anexar arquivo"
                disabled={desabilitado}
                onClick={() => inputArquivo.current?.click()}
                className={classeIcone}
              >
                <Plus />
              </Button>
            {automacoes ? (
              <BotaoAutomacoes automacoes={automacoes} desabilitado={desabilitado} className="max-md:hidden" />
            ) : null}
            {aoAgendar ? (
                              <Button
                  variant="fantasma"
                  tamanho="icone-sm"
                  aria-label="Agendar mensagem"
                title="Agendar mensagem"
                  disabled={desabilitado || legendaGrande}
                  onClick={() => setAgendando(true)}
                  className={cn(classeIcone, 'max-md:hidden')}
                >
                  <CalendarClock />
                </Button>
            ) : null}
            {iaNaMensagem ? (
              <BotaoMelhorar
                ia={iaNaMensagem}
                texto={texto}
                desabilitado={desabilitado}
                carregando={Boolean(previa?.carregando)}
                aoEscolher={(modo) => void melhorar(modo)}
                className="max-md:hidden"
              />
            ) : null}
                          <Button
                variant="fantasma"
                tamanho="icone-sm"
                aria-label="Gravar áudio"
                title="Gravar áudio"
                disabled={desabilitado || gravador.estado === 'pedindo'}
                onClick={() => void gravador.iniciar()}
                className={classeIcone}
              >
                <Mic />
              </Button>
            {temMaisAcoes ? (
              <FolhaMaisAcoes
                desabilitado={desabilitado}
                automacoes={automacoes}
                aoAgendar={aoAgendar ? () => setAgendando(true) : undefined}
                agendarDesabilitado={legendaGrande}
                ia={iaNaMensagem}
                texto={texto}
                aoMelhorar={(modo) => void melhorar(modo)}
              />
            ) : null}
          </div>
        ) : null}
        {listaAberta ? (
          <ListaMencionaveis
            id={idLista}
            opcoes={opcoesMencao}
            ativa={ativa}
            aoEscolher={escolherMencao}
            aoPassar={setOpcaoAtiva}
          />
        ) : null}
        {/* Campo em pílula (cantos totalmente arredondados numa linha), com o emoji dentro, à direita. */}
        <div className="flex min-h-10 min-w-0 flex-1 items-end rounded-[20px] border border-borda bg-superficie has-[textarea:disabled]:opacity-70 has-[textarea:focus-visible]:border-primaria-traco has-[textarea:focus-visible]:ring-3 has-[textarea:focus-visible]:ring-primaria/15 pointer-coarse:min-h-11 pointer-coarse:rounded-[22px]">
          <textarea
            ref={area}
            rows={1}
            value={valor}
            // Com a prévia do Melhorar aberta (ou carregando), o campo trava: "Usar" nunca apaga o que foi digitado.
            disabled={desabilitado || previaAberta}
            onChange={(e) => {
              mudarValor(e.target.value)
              lerMencao(e.target)
            }}
            onSelect={(e) => lerMencao(e.currentTarget)}
            onBlur={() => setMencao(null)}
            onKeyDown={aoTeclar}
            placeholder={
              desabilitado && motivoDesabilitado
                ? motivoDesabilitado
                : emNota
                  ? 'Só a equipe vê — não vai para o cliente'
                  : anexo
                    ? 'Adicionar legenda'
                    : 'Mensagem…'
            }
            aria-label={emNota ? 'Texto da nota' : anexo ? 'Legenda' : 'Mensagem'}
            maxLength={emNota ? LIMITE_NOTA : anexo ? LIMITE_LEGENDA : undefined}
            aria-invalid={legendaGrande || notaGrande || undefined}
            aria-describedby={idContador}
            aria-autocomplete={emNota ? 'list' : undefined}
            aria-controls={listaAberta ? idLista : undefined}
            aria-activedescendant={listaAberta ? idOpcaoMencao(idLista, ativa) : undefined}
            className="max-h-40 min-h-[38px] min-w-0 flex-1 resize-none bg-transparent py-[9px] pl-4 pr-1 text-[15px] leading-5 placeholder:text-texto-3 focus-visible:outline-none disabled:cursor-not-allowed pointer-coarse:min-h-[42px] pointer-coarse:py-[11px] pointer-coarse:text-base"
          />
          <SeletorEmoji
            aoEscolher={inserirEmoji}
            desabilitado={desabilitado || previaAberta}
            aoFecharFocar={() => area.current?.focus()}
            aoEscolherFigurinha={emNota ? undefined : aoEnviarFigurinha}
            alinhar="end"
            className="m-[3px] size-8 shrink-0 pointer-coarse:m-0 pointer-coarse:size-[42px] [&_svg]:size-5"
          />
        </div>
        {podeEnviar ? (
          <Button
            tamanho="icone"
            aria-label={emNota ? 'Enviar nota' : 'Enviar'}
            onClick={enviar}
            disabled={desabilitado || legendaGrande || notaVazia || notaGrande}
            onContextMenu={(e) => {
              // Atalho: clique direito no enviar abre o agendamento (a seta colada no botão saiu).
              if (emNota || !aoAgendar || desabilitado || legendaGrande) return
              e.preventDefault()
              setAgendando(true)
            }}
            className="size-10 shrink-0 rounded-full pointer-coarse:size-11 [&_svg]:size-5"
          >
            <SendHorizontal />
          </Button>
        ) : null}
      </div>
      {mostrarContador ? (
        <p
          id="contador-legenda"
          role="status"
          className={cn('-mt-1.5 px-4 pb-2 text-right text-[11px] tabular-nums', legendaGrande ? 'text-perigo-texto' : 'text-texto-3')}
        >
          {legendaGrande ? 'Legenda acima do limite · ' : ''}
          {tamanhoLegenda}/{LIMITE_LEGENDA}
        </p>
      ) : null}
      {mostrarContadorNota ? (
        <p
          id="contador-nota"
          role="status"
          className={cn('-mt-1.5 px-4 pb-2 text-right text-[11px] tabular-nums', textoNota.length >= LIMITE_NOTA ? 'text-perigo-texto' : 'text-nota-texto')}
        >
          {textoNota.length >= LIMITE_NOTA ? 'Limite da nota · ' : ''}
          {textoNota.length}/{LIMITE_NOTA}
        </p>
      ) : null}
      {aoAgendar ? (
        <DialogoAgendar
          aberto={agendando}
          aoMudar={setAgendando}
          modo="criar"
          inicial={{ texto }}
          anexo={anexo ? { nome: anexo.arquivo.name, tipo: anexo.tipo } : null}
          nomeAssinatura={assinatura?.ligado ? assinatura.nome : null}
          aoConfirmar={agendar}
        />
      ) : null}
    </div>
  )
}


/** Dispara a automação e avisa o resultado; guarda qual está em andamento para travar a lista. */
function useExecutarAutomacao(automacoes: AutomacoesCaixa | undefined, aoTerminar?: () => void) {
  const [executando, setExecutando] = useState<string | null>(null)
  async function executar(a: { id: string; nome: string }) {
    if (!automacoes || executando) return
    setExecutando(a.id)
    try {
      await automacoes.aoExecutar(a.id)
      toast.success(`Automação "${a.nome}" iniciada`)
      aoTerminar?.()
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Não foi possível executar a automação.')
    } finally {
      setExecutando(null)
    }
  }
  return { executando, executar }
}

/** Lista das automações manuais (popover do desktop e folha do celular). */
function ListaAutomacoes({
  automacoes,
  executando,
  aoEscolher,
  grande,
}: {
  automacoes: AutomacoesCaixa
  executando: string | null
  aoEscolher: (a: { id: string; nome: string }) => void
  /** Itens de 44 px (folha do celular). */
  grande?: boolean
}) {
  if (automacoes.carregando) {
    return (
      <div className="flex justify-center py-3">
        <Spinner rotulo="Carregando automações" />
      </div>
    )
  }
  if (automacoes.erro) return <p className="px-2 py-2 text-[13px] text-perigo-texto">Não foi possível carregar as automações.</p>
  if (automacoes.lista.length === 0) {
    return <p className="px-2 py-2 text-[13px] text-texto-3">Nenhuma automação publicada com gatilho manual.</p>
  }
  return (
    <ul className="flex flex-col">
      {automacoes.lista.map((a) => (
        <li key={a.id}>
          <button
            type="button"
            disabled={executando !== null}
            onClick={() => aoEscolher(a)}
            className={cn(
              'flex w-full items-center gap-2 rounded-[6px] px-2 text-left text-sm text-texto hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco disabled:opacity-60',
              grande ? 'min-h-11' : 'min-h-8 pointer-coarse:min-h-11',
            )}
          >
            <Bot className="size-4 shrink-0 text-texto-3" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{a.nome}</span>
            {executando === a.id ? <Spinner className="size-4" /> : null}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** `Bot`: executar automação nesta conversa (popover). */
function BotaoAutomacoes({
  automacoes,
  desabilitado,
  className,
}: {
  automacoes: AutomacoesCaixa
  desabilitado?: boolean
  className?: string
}) {
  const [aberto, setAberto] = useState(false)
  const { executando, executar } = useExecutarAutomacao(automacoes, () => setAberto(false))
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <Button
          variant="fantasma"
          tamanho="icone-sm"
          aria-label="Executar automação"
          title="Executar automação"
          disabled={desabilitado}
          className={cn(classeIcone, aberto && 'bg-hover text-texto', className)}
        >
          <Bot />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={8} className="w-72 p-1.5" aria-label="Executar automação">
        <p className="px-2 pb-1 pt-0.5 text-xs font-semibold text-texto-2">Executar automação nesta conversa</p>
        <ListaAutomacoes automacoes={automacoes} executando={executando} aoEscolher={(a) => void executar(a)} />
      </PopoverContent>
    </Popover>
  )
}

/** Celular (< md): "⋯" abre uma folha de baixo com automação, agendar e IA, cada um rotulado. */
function FolhaMaisAcoes({
  desabilitado,
  automacoes,
  aoAgendar,
  agendarDesabilitado,
  ia,
  texto,
  aoMelhorar,
}: {
  desabilitado?: boolean
  automacoes?: AutomacoesCaixa
  aoAgendar?: () => void
  agendarDesabilitado?: boolean
  ia: IaCaixa | null
  texto: string
  aoMelhorar: (modo: ModoMelhorar) => void
}) {
  const [aberta, setAberta] = useState(false)
  const { executando, executar } = useExecutarAutomacao(automacoes, () => setAberta(false))
  const motivoIa = !ia ? null : !ia.configurada ? MSG_IA_NAO_CONFIGURADA : !texto.trim() ? 'Escreva uma mensagem para melhorar' : null
  const classeItem =
    'flex min-h-11 w-full items-center gap-3 rounded-ui px-3 text-left text-sm text-texto hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco disabled:opacity-50 [&_svg]:size-5 [&_svg]:shrink-0 [&_svg]:text-texto-2'
  return (
    <Sheet open={aberta} onOpenChange={setAberta}>
      <SheetTrigger asChild>
        <Button
          variant="fantasma"
          tamanho="icone-sm"
          aria-label="Mais ações"
          title="Mais ações"
          disabled={desabilitado}
          className={cn(classeIcone, 'md:hidden')}
        >
          <Ellipsis />
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className="max-h-[85dvh] gap-0 rounded-t-cartao pb-[env(safe-area-inset-bottom)]">
        <div className="border-b border-borda px-4 py-3 pr-14">
          <SheetTitle className="text-base font-semibold">Mais ações</SheetTitle>
          <SheetDescription className="sr-only">Agendar, executar automação e melhorar o texto com IA</SheetDescription>
        </div>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-2">
          {aoAgendar ? (
            <button
              type="button"
              className={classeItem}
              disabled={agendarDesabilitado}
              onClick={() => {
                setAberta(false)
                aoAgendar()
              }}
            >
              <CalendarClock aria-hidden /> Agendar mensagem
            </button>
          ) : null}
          {automacoes ? (
            <section aria-label="Executar automação">
              <h3 className="flex items-center gap-2 px-3 pb-1 text-xs font-semibold text-texto-2">
                <Bot className="size-4" aria-hidden /> Executar automação
              </h3>
              <ListaAutomacoes automacoes={automacoes} executando={executando} aoEscolher={(a) => void executar(a)} grande />
            </section>
          ) : null}
          {ia ? (
            <section aria-label="Melhorar texto com IA">
              <h3 className="flex items-center gap-2 px-3 pb-1 text-xs font-semibold text-texto-2">
                <Sparkles className="size-4 text-primaria-texto" aria-hidden /> Melhorar texto com IA
              </h3>
              {motivoIa ? <p className="px-3 pb-1 text-xs text-texto-3">{motivoIa}</p> : null}
              {MODOS_MELHORAR.map((m) => (
                <button
                  key={m.modo}
                  type="button"
                  className={cn(classeItem, 'flex-col items-start justify-center gap-0 py-1.5')}
                  disabled={Boolean(motivoIa)}
                  onClick={() => {
                    setAberta(false)
                    aoMelhorar(m.modo)
                  }}
                >
                  <span>{m.rotulo}</span>
                  <span className="text-xs text-texto-3">{m.descricao}</span>
                </button>
              ))}
            </section>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function SegmentoModo({
  ativo,
  desabilitado,
  aoClicar,
  nota,
  children,
}: {
  ativo: boolean
  desabilitado?: boolean
  aoClicar: () => void
  nota?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={ativo}
      disabled={desabilitado}
      onClick={aoClicar}
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-texto-2 transition-colors hover:text-texto disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:h-11 pointer-coarse:px-3.5 [&_svg]:size-3.5',
        ativo && 'bg-superficie text-texto shadow-ui',
        ativo && nota && 'text-nota-texto hover:text-nota-texto',
      )}
    >
      {children}
    </button>
  )
}

/** Mensagem da API (ex.: "Limite diário de IA atingido, volta amanhã.") ou uma genérica. */
function mensagemErroIa(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'A IA não respondeu agora. Tente de novo.'
}
