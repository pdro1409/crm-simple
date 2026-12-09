import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { CalendarClock, ChevronUp, FileText, Mic, Paperclip, PenLine, Plus, SendHorizontal, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Dica } from '@/components/ui/tooltip'
import { duracao, tamanhoArquivo } from '@/lib/formato'
import { cn } from '@/lib/utils'
import { DialogoAgendar, type ValoresAgendamento } from '../agendadas/DialogoAgendar'
import { inserirNoCursor } from '../emoji/inserir-no-cursor'
import type { EscolhaFigurinha } from '../emoji/PainelFigurinhas'
import { SeletorEmoji } from '../emoji/SeletorEmoji'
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
 * Estado do botão de assinar (vem de `useAssinar`). Sem ele, a caixa não mostra o botão. `estado` ausente =
 * `pronto`. `carregando`: botão desabilitado ("Carregando perfil…"); `erro`: o botão tenta de novo.
 */
export type AssinaturaCaixa = {
  ligado: boolean
  nome: string | null
  alternar: () => void
  estado?: 'carregando' | 'erro' | 'pronto'
  tentarDeNovo?: () => void
}

const DICA_CARREGANDO_PERFIL = 'Carregando perfil…'
const DICA_ERRO_PERFIL = 'Não foi possível carregar o perfil'

function rotuloAssinar(assinatura: AssinaturaCaixa): string {
  if (assinatura.estado === 'carregando') return DICA_CARREGANDO_PERFIL
  if (assinatura.estado === 'erro') return DICA_ERRO_PERFIL
  return assinatura.nome ? `Assinar como ${assinatura.nome}` : 'Assinar mensagens'
}

export type AgendamentoCaixa = ValoresAgendamento & { anexo?: { arquivo: File; tipo: TipoArquivo } }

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
}) {
  const [texto, setTexto] = useState('')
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

  useEffect(() => {
    if (gravador.erro) {
      toast.error(gravador.erro)
      gravador.limparErro()
    }
  }, [gravador])

  // Escolher "Responder" leva o foco ao campo.
  const respondendoId = respondendo?.mensagemId
  useEffect(() => {
    if (respondendoId) area.current?.focus()
  }, [respondendoId])

  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    // Vazio: uma linha. O `scrollHeight` contaria o placeholder quebrado num campo estreito.
    if (!texto) return
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [texto])

  useLayoutEffect(() => {
    const el = area.current
    const pos = cursorPendente.current
    if (!el || pos === null) return
    cursorPendente.current = null
    el.focus()
    el.setSelectionRange(pos, pos)
  }, [texto])

  function inserirEmoji(emoji: string) {
    const el = area.current
    const r = inserirNoCursor(texto, el?.selectionStart, el?.selectionEnd, emoji)
    cursorPendente.current = r.cursor
    setTexto(r.texto)
  }

  function enviar() {
    if (desabilitado) return
    const limpo = texto.trim()
    if (anexo) {
      if (limpo.length > LIMITE_LEGENDA) return
      aoEnviarArquivo(anexo.arquivo, anexo.tipo, limpo || undefined)
      setAnexo(null)
      setTexto('')
      return
    }
    if (!limpo) return
    const resultado = aoEnviarTexto(limpo)
    setTexto('')
    if (resultado) resultado.catch(() => setTexto((atual) => (atual.trim() ? atual : limpo)))
  }

  function aoTeclar(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Escape' && respondendo && aoCancelarResposta) {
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
    toast.success('Mensagem agendada')
  }

  const botaoAssinar = assinatura ? (
    <BotaoAssinar assinatura={assinatura} desabilitado={desabilitado || gravador.estado === 'gravando'} audio={gravador.estado === 'gravando'} />
  ) : null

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
        {botaoAssinar}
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

  const podeEnviar = texto.trim().length > 0 || anexo !== null
  const tamanhoLegenda = anexo ? texto.trim().length : 0
  const legendaGrande = tamanhoLegenda > LIMITE_LEGENDA
  const mostrarContador = anexo !== null && texto.length >= AVISO_LEGENDA

  return (
    <div className="@container border-t border-borda bg-superficie-2">
      {respondendo && aoCancelarResposta ? (
        <FaixaResposta respondendo={respondendo} aoCancelar={aoCancelarResposta} />
      ) : null}
      {anexo ? (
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
        Caixa estreita (menos de 32rem: celular, ou chat apertado entre lista e painel): "+" (anexar, agendar,
        assinar), emoji dentro da pílula do campo e enviar/microfone; o campo fica com ~65% da largura.
        Caixa larga (`@lg`, container query): anexar, emoji, assinar, campo e enviar, cada um solto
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
              aria-label={assinatura?.ligado ? 'Mais opções (assinatura ligada)' : 'Mais opções'}
              disabled={desabilitado}
              className="relative size-11 rounded-full text-texto-2 @lg:hidden [&_svg]:size-6"
            >
              <Plus />
              {assinatura?.ligado ? (
                <span aria-hidden className="absolute right-2 top-2 size-2 rounded-full bg-primaria ring-2 ring-superficie-2" />
              ) : null}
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
            {assinatura ? (
              <>
                <MenuSeparator />
                {assinatura.estado === 'erro' ? (
                  <MenuItem onSelect={() => assinatura.tentarDeNovo?.()}>
                    <PenLine />
                    <span className="min-w-0 flex-1 truncate">{DICA_ERRO_PERFIL} · Tentar de novo</span>
                  </MenuItem>
                ) : (
                  <MenuCheckboxItem
                    checked={assinatura.ligado}
                    disabled={assinatura.estado === 'carregando'}
                    onCheckedChange={() => assinatura.alternar()}
                  >
                    <PenLine />
                    <span className="min-w-0 flex-1 truncate">{rotuloAssinar(assinatura)}</span>
                  </MenuCheckboxItem>
                )}
              </>
            ) : null}
          </MenuContent>
        </Menu>
        <Button
          variant="fantasma"
          tamanho="icone"
          aria-label="Anexar arquivo"
          disabled={desabilitado}
          onClick={() => inputArquivo.current?.click()}
          className="size-11 rounded-full text-texto-2 @max-lg:hidden [&_svg]:size-5"
        >
          <Paperclip />
        </Button>
        {assinatura ? (
          <BotaoAssinar
            assinatura={assinatura}
            desabilitado={desabilitado}
            audio={false}
            className="@max-lg:hidden @lg:order-1"
          />
        ) : null}
        <div className="flex min-w-0 flex-1 items-end rounded-[22px] border border-transparent bg-superficie shadow-ui has-[textarea:disabled]:opacity-70 has-[textarea:focus-visible]:border-primaria has-[textarea:focus-visible]:ring-3 has-[textarea:focus-visible]:ring-primaria/15 @lg:contents">
          <SeletorEmoji
            aoEscolher={inserirEmoji}
            desabilitado={desabilitado}
            aoFecharFocar={() => area.current?.focus()}
            aoEscolherFigurinha={aoEnviarFigurinha}
          />
          <textarea
            ref={area}
            rows={1}
            value={texto}
            disabled={desabilitado}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={aoTeclar}
            placeholder={desabilitado && motivoDesabilitado ? motivoDesabilitado : anexo ? 'Adicionar legenda' : 'Digite uma mensagem'}
            aria-label={anexo ? 'Legenda' : 'Mensagem'}
            maxLength={anexo ? LIMITE_LEGENDA : undefined}
            aria-invalid={legendaGrande || undefined}
            aria-describedby={mostrarContador ? 'contador-legenda' : undefined}
            className={cn(
              'max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent py-[11px] pl-0.5 pr-3 text-[15px] leading-5 placeholder:text-texto-3 focus-visible:outline-none disabled:cursor-not-allowed pointer-coarse:text-base',
              '@lg:order-2 @lg:rounded-[22px] @lg:border @lg:border-transparent @lg:bg-superficie @lg:px-4 @lg:shadow-ui @lg:focus-visible:border-primaria @lg:focus-visible:ring-3 @lg:focus-visible:ring-primaria/15 @lg:disabled:opacity-70',
            )}
          />
        </div>
        {podeEnviar ? (
          <div className="flex shrink-0 items-center @lg:order-3">
            <Button
              tamanho="icone"
              aria-label="Enviar"
              onClick={enviar}
              disabled={desabilitado || legendaGrande}
              onContextMenu={(e) => {
                // Na caixa estreita o agendamento fica no "+" (a seta ao lado do enviar some).
                if (!aoAgendar || !setaAgendar.current?.offsetParent) return
                e.preventDefault()
                setMenuAberto(true)
              }}
              className={cn('size-11 rounded-full [&_svg]:size-5', aoAgendar && '@lg:rounded-r-none')}
            >
              <SendHorizontal />
            </Button>
            {aoAgendar ? (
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
      {aoAgendar ? (
        <DialogoAgendar
          aberto={agendando}
          aoMudar={setAgendando}
          modo="criar"
          inicial={{ texto, assinar: assinatura?.ligado ?? false }}
          anexo={anexo ? { nome: anexo.arquivo.name, tipo: anexo.tipo } : null}
          nomeAssinatura={assinatura?.nome ?? null}
          aoConfirmar={agendar}
        />
      ) : null}
    </div>
  )
}

function BotaoAssinar({
  assinatura,
  desabilitado,
  audio,
  className,
}: {
  assinatura: AssinaturaCaixa
  desabilitado?: boolean
  audio: boolean
  className?: string
}) {
  const erro = !audio && assinatura.estado === 'erro'
  // Carregando: `aria-disabled` em vez de `disabled`, para a dica "Carregando perfil…" aparecer no hover/foco.
  const carregando = !desabilitado && assinatura.estado === 'carregando'
  const rotulo = audio ? 'Áudio vai sem assinatura' : rotuloAssinar(assinatura)
  return (
    <Dica texto={rotulo} lado="top">
      <Button
        variant="fantasma"
        tamanho="icone"
        aria-label={erro ? `${rotulo}. Tentar de novo` : rotulo}
        aria-pressed={erro || carregando ? undefined : !audio && assinatura.ligado}
        aria-disabled={carregando || undefined}
        disabled={desabilitado}
        onClick={carregando ? undefined : erro ? () => assinatura.tentarDeNovo?.() : assinatura.alternar}
        className={cn(
          'size-11 rounded-full text-texto-2 [&_svg]:size-5',
          carregando && 'cursor-not-allowed opacity-50 hover:bg-transparent',
          className,
          !audio && assinatura.ligado && 'bg-primaria-suave text-primaria-texto hover:bg-primaria-suave hover:text-primaria-texto',
        )}
      >
        <PenLine />
      </Button>
    </Dica>
  )
}
