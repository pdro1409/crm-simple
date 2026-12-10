import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  CalendarClock,
  ChevronUp,
  FileText,
  Lightbulb,
  Lock,
  MessageSquare,
  Mic,
  Paperclip,
  Plus,
  SendHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/dropdown-menu'
import { duracao, tamanhoArquivo } from '@/lib/formato'
import { cn } from '@/lib/utils'
import { DialogoAgendar, type ValoresAgendamento } from '../agendadas/DialogoAgendar'
import { inserirNoCursor } from '../emoji/inserir-no-cursor'
import type { EscolhaFigurinha } from '../emoji/PainelFigurinhas'
import { SeletorEmoji } from '../emoji/SeletorEmoji'
import { BotaoMelhorar } from '../ia/BotaoMelhorar'
import { MSG_IA_NAO_CONFIGURADA, type IaCaixa, type ModoMelhorar } from '../ia/ia'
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
  const [menuAberto, setMenuAberto] = useState(false)
  const [agendando, setAgendando] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const inputArquivo = useRef<HTMLInputElement>(null)
  const setaAgendar = useRef<HTMLButtonElement>(null)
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

  if (gravador.estado === 'gravando') {
    return (
      <div className="flex min-h-16 items-center gap-2 border-t border-borda bg-superficie-2 px-3 py-2.5">
        <Button
          variant="fantasma"
          tamanho="icone"
          aria-label="Cancelar gravação"
          onClick={gravador.cancelar}
          className="rounded-full text-texto-2 hover:text-perigo"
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
      {/*
        Caixa estreita (menos de 32rem: celular, ou chat apertado entre lista e painel): "+" (anexar, agendar),
        emoji dentro da pílula do campo e enviar/microfone; o campo fica com ~65% da largura.
        Caixa larga (`@lg`, container query): anexar, emoji, campo e enviar, cada um solto
        (a pílula vira `contents` e a ordem vem de `@lg:order-*`).
      */}
      <div className="flex min-h-16 items-end gap-1.5 px-3 py-2.5 @max-lg:px-2">
        <input
          ref={inputArquivo}
          type="file"
          className="hidden"
          accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
          onChange={(e) => aoEscolherArquivo(e.target.files)}
          data-testid="input-arquivo"
        />
        <Menu>
          <MenuTrigger asChild>
            <Button
              variant="fantasma"
              tamanho="icone"
              aria-label="Mais opções"
              disabled={desabilitado}
              className={cn('relative size-11 rounded-full text-texto-2 @lg:hidden [&_svg]:size-6', emNota && 'hidden')}
            >
              <Plus />
            </Button>
          </MenuTrigger>
          <MenuContent side="top" align="start" className="w-64">
            <MenuItem onSelect={() => inputArquivo.current?.click()}>
              <Paperclip /> Anexar arquivo
            </MenuItem>
            {aoAgendar ? (
              <MenuItem disabled={legendaGrande} onSelect={() => setAgendando(true)}>
                <CalendarClock /> Agendar mensagem…
              </MenuItem>
            ) : null}
          </MenuContent>
        </Menu>
        <Button
          variant="fantasma"
          tamanho="icone"
          aria-label="Anexar arquivo"
          disabled={desabilitado}
          onClick={() => inputArquivo.current?.click()}
          className={cn('size-11 rounded-full text-texto-2 @max-lg:hidden [&_svg]:size-5', emNota && 'hidden')}
        >
          <Paperclip />
        </Button>
        {listaAberta ? (
          <ListaMencionaveis
            id={idLista}
            opcoes={opcoesMencao}
            ativa={ativa}
            aoEscolher={escolherMencao}
            aoPassar={setOpcaoAtiva}
          />
        ) : null}
        <div className="flex min-w-0 flex-1 items-end rounded-[22px] border border-transparent bg-superficie shadow-ui has-[textarea:disabled]:opacity-70 has-[textarea:focus-visible]:border-primaria has-[textarea:focus-visible]:ring-3 has-[textarea:focus-visible]:ring-primaria/15 @lg:contents">
          <SeletorEmoji
            aoEscolher={inserirEmoji}
            desabilitado={desabilitado || previaAberta}
            aoFecharFocar={() => area.current?.focus()}
            aoEscolherFigurinha={emNota ? undefined : aoEnviarFigurinha}
          />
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
                    : 'Digite uma mensagem'
            }
            aria-label={emNota ? 'Texto da nota' : anexo ? 'Legenda' : 'Mensagem'}
            maxLength={emNota ? LIMITE_NOTA : anexo ? LIMITE_LEGENDA : undefined}
            aria-invalid={legendaGrande || notaGrande || undefined}
            aria-describedby={idContador}
            aria-autocomplete={emNota ? 'list' : undefined}
            aria-controls={listaAberta ? idLista : undefined}
            aria-activedescendant={listaAberta ? idOpcaoMencao(idLista, ativa) : undefined}
            className={cn(
              'max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-[11px] pl-0.5 pr-3 text-[15px] leading-5 placeholder:text-texto-3 focus-visible:outline-none disabled:cursor-not-allowed pointer-coarse:text-base',
              '@lg:order-2 @lg:rounded-[22px] @lg:border @lg:border-transparent @lg:bg-superficie @lg:px-4 @lg:shadow-ui @lg:focus-visible:border-primaria @lg:focus-visible:ring-3 @lg:focus-visible:ring-primaria/15 @lg:disabled:opacity-70',
            )}
          />
          {iaNaMensagem ? (
            <BotaoMelhorar
              ia={iaNaMensagem}
              texto={texto}
              desabilitado={desabilitado}
              carregando={Boolean(previa?.carregando)}
              aoEscolher={(modo) => void melhorar(modo)}
              className="@lg:order-2"
            />
          ) : null}
        </div>
        {podeEnviar ? (
          <div className="flex shrink-0 items-center @lg:order-3">
            <Button
              tamanho="icone"
              aria-label={emNota ? 'Enviar nota' : 'Enviar'}
              onClick={enviar}
              disabled={desabilitado || legendaGrande || notaVazia || notaGrande}
              onContextMenu={(e) => {
                // Na caixa estreita o agendamento fica no "+" (a seta ao lado do enviar some).
                if (emNota || !aoAgendar || !setaAgendar.current?.offsetParent) return
                e.preventDefault()
                setMenuAberto(true)
              }}
              className={cn('size-11 rounded-full [&_svg]:size-5', aoAgendar && !emNota && '@lg:rounded-r-none')}
            >
              <SendHorizontal />
            </Button>
            {aoAgendar && !emNota ? (
              <Menu open={menuAberto} onOpenChange={setMenuAberto}>
                <MenuTrigger asChild>
                  <Button
                    ref={setaAgendar}
                    tamanho="icone"
                    aria-label="Mais opções de envio"
                    disabled={desabilitado || legendaGrande}
                    className="h-11 w-8 rounded-l-none rounded-r-full border-l border-sobre-primaria/25 @max-lg:hidden pointer-coarse:w-9 [&_svg]:size-4"
                  >
                    <ChevronUp />
                  </Button>
                </MenuTrigger>
                <MenuContent side="top" align="end">
                  <MenuItem onSelect={() => setAgendando(true)}>
                    <CalendarClock /> Agendar mensagem…
                  </MenuItem>
                </MenuContent>
              </Menu>
            ) : null}
          </div>
        ) : (
          <Button
            variant="fantasma"
            tamanho="icone"
            aria-label="Gravar áudio"
            disabled={desabilitado || gravador.estado === 'pedindo'}
            onClick={() => void gravador.iniciar()}
            className="size-11 rounded-full text-texto-2 @lg:order-3 [&_svg]:size-5"
          >
            <Mic />
          </Button>
        )}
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
