import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { AlertCircle, Download, Mic, Pause, Play } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { duracao as formatarDuracao } from '@/lib/formato'
import { cn } from '@/lib/utils'
import {
  aoComecarATocar,
  aoPararDeTocar,
  cacheOndas,
  carregarOnda,
  picosPlaceholder,
  proximaVelocidade,
  rotuloVelocidade,
  velocidadeAudio,
} from './player-audio'

/** Quanto as setas avançam ou recuam, em segundos. */
const PASSO_S = 5

export type AutorAudio = { nome: string; semente: string; foto?: string | null }

/**
 * Player de áudio no estilo do WhatsApp: play/pausa, forma de onda clicável, tempo,
 * velocidade (1×, 1,5×, 2×) e avatar do lead (recebido) ou microfone (enviado).
 * Serve para áudio gravado (PTT) e arquivo de áudio comum.
 */
export function PlayerAudio({
  id,
  src,
  saida,
  erro,
  aoErro,
  aoCarregar,
  aoBaixar,
  autor,
}: {
  /** Id da mensagem: chave do cache da forma de onda e semente do placeholder. */
  id: string
  /** URL do áudio; ausente enquanto a URL assinada é pedida. */
  src: string | undefined
  /** Bolha enviada (azul claro): destaque um tom mais forte. */
  saida: boolean
  /** Áudio indisponível (já tentou renovar a URL). */
  erro: boolean
  /** O elemento `<audio>` falhou: quem chama renova a URL. */
  aoErro?: () => void
  aoCarregar?: () => void
  aoBaixar?: () => void | Promise<void>
  /** Lead que mandou o áudio (só nos recebidos). */
  autor?: AutorAudio
}) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const arrastando = useRef(false)
  const [srcEmUso, setSrcEmUso] = useState(src)
  const [pronto, setPronto] = useState(false)
  const [tocando, setTocando] = useState(false)
  const [atual, setAtual] = useState(0)
  const [duracaoEl, setDuracaoEl] = useState(0)
  const [baixando, setBaixando] = useState(false)
  const [, redesenhar] = useReducer((x: number) => x + 1, 0)
  const velocidade = useSyncExternalStore(velocidadeAudio.assinar, velocidadeAudio.get, velocidadeAudio.get)

  // URL renovada: só troca quando não está tocando, para a renovação periódica não cortar o áudio.
  if (src !== srcEmUso && !tocando) {
    setSrcEmUso(src)
    setPronto(false)
    setAtual(0)
  }

  // Forma de onda calculada do próprio arquivo (em cache por id).
  useEffect(() => {
    if (!srcEmUso || cacheOndas.has(id)) return
    let vivo = true
    void carregarOnda(id, srcEmUso).then(() => {
      if (vivo) redesenhar()
    })
    return () => {
      vivo = false
    }
  }, [id, srcEmUso])

  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    el.defaultPlaybackRate = velocidade
    el.playbackRate = velocidade
  }, [velocidade, srcEmUso])

  // Ao sair da tela, o áudio para (elemento solto continuaria tocando) e sai do "tocando agora".
  const ligarAudio = useCallback((el: HTMLAudioElement | null) => {
    audioRef.current = el
    if (!el) return
    return () => {
      if (!el.paused) el.pause()
      aoPararDeTocar(el)
      audioRef.current = null
    }
  }, [])

  if (erro) return <ErroAudio aoBaixar={aoBaixar} baixando={baixando} setBaixando={setBaixando} />

  const onda = cacheOndas.get(id)
  const picos = onda?.picos ?? picosPlaceholder(id)
  const total = Number.isFinite(duracaoEl) && duracaoEl > 0 ? duracaoEl : (onda?.duracao ?? 0)
  const fracao = total > 0 ? Math.min(1, atual / total) : 0
  const tocadas = Math.round(fracao * picos.length)
  /** Barra sob a posição atual (leve destaque enquanto toca). */
  const barraAtual = Math.min(picos.length - 1, Math.floor(fracao * picos.length))
  const habilitado = pronto && Boolean(srcEmUso)

  function irPara(segundos: number) {
    const el = audioRef.current
    if (!el || !habilitado || total <= 0) return
    const t = Math.min(total, Math.max(0, segundos))
    el.currentTime = t
    setAtual(t)
  }

  function alternar() {
    const el = audioRef.current
    if (!el || !habilitado) return
    if (el.paused) {
      const p = el.play()
      if (p) p.catch(() => setTocando(false))
    } else el.pause()
  }

  function seekPeloPonteiro(e: PointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    if (r.width <= 0) return
    irPara(((e.clientX - r.left) / r.width) * total)
  }

  function aoTecla(e: KeyboardEvent<HTMLDivElement>) {
    const mapa: Record<string, number> = {
      ArrowRight: atual + PASSO_S,
      ArrowUp: atual + PASSO_S,
      ArrowLeft: atual - PASSO_S,
      ArrowDown: atual - PASSO_S,
      Home: 0,
      End: total,
    }
    if (!(e.key in mapa)) return
    e.preventDefault()
    irPara(mapa[e.key]!)
  }

  const corTocada = saida ? 'bg-audio-destaque-saida' : 'bg-audio-destaque'
  const mostrarAtual = tocando || atual > 0

  return (
    <div
      data-tocando={tocando ? '' : undefined}
      className="player-audio group/player flex w-[272px] max-w-full items-center gap-2 px-1 pt-1"
    >
      {srcEmUso ? (
        <audio
          ref={ligarAudio}
          src={srcEmUso}
          preload="metadata"
          className="hidden"
          onLoadedMetadata={(e) => {
            setDuracaoEl(e.currentTarget.duration)
            e.currentTarget.defaultPlaybackRate = velocidade
            e.currentTarget.playbackRate = velocidade
            setPronto(true)
            aoCarregar?.()
          }}
          onCanPlay={() => setPronto(true)}
          onDurationChange={(e) => setDuracaoEl(e.currentTarget.duration)}
          onTimeUpdate={(e) => {
            if (!arrastando.current) setAtual(e.currentTarget.currentTime)
          }}
          onPlay={(e) => {
            aoComecarATocar(e.currentTarget)
            setTocando(true)
          }}
          onPause={(e) => {
            aoPararDeTocar(e.currentTarget)
            setTocando(false)
          }}
          onEnded={(e) => {
            const el = e.currentTarget
            aoPararDeTocar(el)
            el.currentTime = 0
            setAtual(0)
            setTocando(false)
          }}
          onError={() => {
            setTocando(false)
            setPronto(false)
            aoErro?.()
          }}
        />
      ) : null}

      <button
        type="button"
        onClick={alternar}
        disabled={!habilitado}
        aria-label={tocando ? 'Pausar áudio' : 'Reproduzir áudio'}
        className={cn(
          'inline-flex size-10 shrink-0 items-center justify-center rounded-full text-sobre-primaria transition-opacity disabled:opacity-50',
          corTocada,
          'pointer-coarse:size-11',
        )}
      >
        {/* Os dois ícones ficam empilhados e trocam com escala e opacidade. */}
        <span className="grid *:col-start-1 *:row-start-1 *:transition-[opacity,scale] *:duration-150 *:ease-out motion-reduce:*:transition-none">
          <Pause
            className={cn('size-4 fill-current', tocando ? 'scale-100 opacity-100' : 'scale-50 opacity-0')}
            aria-hidden
          />
          <Play
            className={cn('ml-0.5 size-4 fill-current', tocando ? 'scale-50 opacity-0' : 'scale-100 opacity-100')}
            aria-hidden
          />
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <div
          role="slider"
          tabIndex={habilitado ? 0 : -1}
          aria-label="Posição do áudio"
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(atual)}
          aria-valuetext={`${formatarDuracao(atual)} de ${formatarDuracao(total)}`}
          aria-disabled={!habilitado || undefined}
          onKeyDown={aoTecla}
          onPointerDown={(e) => {
            if (!habilitado) return
            arrastando.current = true
            e.currentTarget.setPointerCapture?.(e.pointerId)
            seekPeloPonteiro(e)
          }}
          onPointerMove={(e) => {
            if (arrastando.current) seekPeloPonteiro(e)
          }}
          onPointerUp={() => {
            arrastando.current = false
          }}
          onPointerCancel={() => {
            arrastando.current = false
          }}
          className={cn(
            'relative flex h-8 touch-none select-none items-center justify-between rounded-[4px]',
            habilitado ? 'cursor-pointer' : 'cursor-default',
          )}
        >
          {picos.map((p, i) => (
            <span
              key={i}
              aria-hidden
              data-tocada={habilitado && i < tocadas ? '' : undefined}
              data-atual={habilitado && i === barraAtual ? '' : undefined}
              className={cn(
                'player-audio-barra w-[2.5px] rounded-full',
                !habilitado ? 'animate-pulse bg-esqueleto' : i < tocadas ? corTocada : 'bg-audio-onda',
              )}
              style={{ height: `${Math.round(p * 100)}%`, '--i': i } as CSSProperties}
            />
          ))}
          {habilitado ? (
            <span
              aria-hidden
              className={cn('player-audio-posicao pointer-events-none absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full', corTocada)}
              style={{ left: `${fracao * 100}%` }}
            />
          ) : null}
        </div>
        <div className="flex h-5 items-center justify-between">
          <span className="text-[11px] leading-none tabular-nums text-bolha-meta">
            {habilitado || total > 0 ? formatarDuracao(mostrarAtual ? atual : total) : '0:00'}
          </span>
          <button
            type="button"
            onClick={() => velocidadeAudio.set(proximaVelocidade(velocidade))}
            aria-label={`Velocidade ${rotuloVelocidade(velocidade)}`}
            className="relative inline-flex h-[18px] min-w-9 items-center justify-center rounded-full bg-audio-pilula px-1.5 text-[11px] font-semibold leading-none tabular-nums text-sobre-audio-pilula before:absolute before:-inset-x-1 before:-inset-y-2 before:content-['']"
          >
            {rotuloVelocidade(velocidade)}
          </button>
        </div>
      </div>

      <IconeAutor autor={saida ? undefined : autor} saida={saida} />
    </div>
  )
}

function IconeAutor({ autor, saida }: { autor?: AutorAudio; saida: boolean }) {
  if (autor)
    return (
      <span className="player-audio-autor relative shrink-0 rounded-full" aria-hidden>
        <Avatar nome={autor.nome} semente={autor.semente} src={autor.foto} className="size-11" />
        <span className="absolute -bottom-0.5 -left-1 inline-flex size-5 items-center justify-center rounded-full bg-bolha-entrada">
          <Mic className="size-3.5 text-bolha-meta transition-colors duration-200 group-data-tocando/player:text-audio-destaque" />
        </span>
      </span>
    )
  return (
    <span
      aria-hidden
      className={cn(
        'player-audio-autor relative inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primaria-suave-2 text-bolha-meta transition-colors duration-200',
        saida ? 'group-data-tocando/player:text-audio-destaque-saida' : 'group-data-tocando/player:text-audio-destaque',
      )}
    >
      <Mic className="size-5" />
    </span>
  )
}

function ErroAudio({
  aoBaixar,
  baixando,
  setBaixando,
}: {
  aoBaixar?: () => void | Promise<void>
  baixando: boolean
  setBaixando: (v: boolean) => void
}) {
  async function baixar() {
    if (!aoBaixar) return
    setBaixando(true)
    try {
      await aoBaixar()
    } finally {
      setBaixando(false)
    }
  }
  return (
    <div role="alert" className="flex w-[272px] max-w-full items-center gap-2 px-1 py-1">
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-perigo-suave text-perigo-traco">
        <AlertCircle className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 text-[13px] leading-tight text-texto-2">Não foi possível tocar o áudio</span>
      {aoBaixar ? (
        <button
          type="button"
          onClick={() => void baixar()}
          disabled={baixando}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[6px] px-2 text-[13px] font-semibold text-primaria-texto hover:bg-hover disabled:opacity-70 pointer-coarse:h-11"
        >
          <Download className="size-3.5" aria-hidden /> Baixar
        </button>
      ) : null}
    </div>
  )
}
