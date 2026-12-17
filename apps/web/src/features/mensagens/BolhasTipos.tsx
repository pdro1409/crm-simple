import { useEffect, useState } from 'react'
import { ExternalLink, ListChecks, MapPin, MessageCirclePlus, Radio, UserRound } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { formatarTelefone, horaCurta } from '@/lib/formato'
import { cn } from '@/lib/utils'
import type { MensagemVista } from './hooks-mensagens'
import {
  chamadaDeVideo,
  lerContatos,
  lerEnquete,
  lerLocalizacao,
  linkMapa,
  midiaVisualizacaoUnica,
  ROTULO_VISUALIZACAO_UNICA,
} from './tipos-mensagem'
import { useMidia } from './use-midia'

/**
 * Conteúdo das bolhas dos tipos novos (figurinha, localização, contato, enquete, visualização única) e a mensagem
 * de sistema da chamada perdida. A moldura (reações, responder, autoria, citação, hora) continua na `Bolha`.
 */

/** Tempo em que uma figurinha sem arquivo ainda pode estar chegando (download da mídia ou envio). */
export const ESPERA_FIGURINHA_MS = 2 * 60_000

/** Diferença máxima entre a montagem da bolha e `criado_em` atribuída a relógio do aparelho fora de hora. */
export const FOLGA_RELOGIO_MS = 5 * 60_000

/**
 * Ainda dentro do prazo de `ms`? O prazo conta de `criado_em`. Se a bolha foi montada menos de 5 minutos depois de
 * `criado_em` (ou antes dele), a diferença pode ser só relógio do aparelho adiantado: aí conta do maior entre os dois,
 * para não esconder o skeleton de uma mensagem que acabou de chegar. Mensagem antiga (aberta horas ou dias depois)
 * conta só de `criado_em`, e já monta sem skeleton. Vira false sozinho quando o prazo passa.
 */
function useRecente(criadoEm: string, ms: number): boolean {
  const [montadaEm] = useState(() => Date.now())
  const criado = new Date(criadoEm).getTime() || 0
  const base = montadaEm - criado < FOLGA_RELOGIO_MS ? Math.max(criado, montadaEm) : criado
  const limite = base + ms
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    const t = setTimeout(() => setAgora(Date.now()), Math.max(0, limite - Date.now()))
    return () => clearTimeout(t)
  }, [limite])
  return agora < limite
}

/**
 * Figurinha: 160 px, sem fundo de bolha (como no WhatsApp). WebP animado anima sozinho no `<img>`. Sem arquivo
 * ainda: o skeleton só nos primeiros 2 minutos (a mídia pode estar chegando; contados de `criado_em`, ou da montagem
 * da bolha quando ela vem menos de 5 minutos depois, por tolerância a relógio); depois, "Figurinha indisponível".
 */
export function ConteudoFigurinha({ m }: { m: MensagemVista }) {
  const recente = useRecente(m.criado_em, ESPERA_FIGURINHA_MS)
  if (m.local?.urlLocal) return <ImagemFigurinha src={m.local.urlLocal} />
  if (!m.midia_path) {
    const podeChegar = m.status === 'pendente' || m.status === 'falhou' || m.direcao === 'entrada'
    return podeChegar && recente ? (
      <Skeleton className="size-40 rounded-ui" aria-label="Carregando figurinha" />
    ) : (
      <IndisponivelFigurinha />
    )
  }
  return <FigurinhaDoBucket path={m.midia_path} />
}

function FigurinhaDoBucket({ path }: { path: string }) {
  const midia = useMidia(path)
  if (midia.carregando) return <Skeleton className="size-40 rounded-ui" aria-label="Carregando figurinha" />
  if (midia.indisponivel) return <IndisponivelFigurinha />
  return <ImagemFigurinha src={midia.url!} aoErro={midia.aoErro} aoCarregar={midia.aoCarregar} />
}

function ImagemFigurinha({ src, aoErro, aoCarregar }: { src: string; aoErro?: () => void; aoCarregar?: () => void }) {
  return (
    <img
      src={src}
      alt="Figurinha"
      className="size-40 object-contain"
      loading="lazy"
      draggable={false}
      onError={aoErro}
      onLoad={aoCarregar}
      data-testid="figurinha"
    />
  )
}

function IndisponivelFigurinha() {
  return (
    <span className="flex size-40 items-center justify-center rounded-ui bg-chat-pilula px-3 text-center text-[13px] italic text-texto-2">
      Figurinha indisponível
    </span>
  )
}

/** Mapa ilustrativo (sem serviço externo): quadriculado em tokens com o pino no centro. */
function MapaIlustrativo({ aoVivo }: { aoVivo: boolean }) {
  return (
    <div
      aria-hidden
      className="relative flex h-28 w-full items-center justify-center overflow-hidden rounded-[6px] bg-primaria-suave"
      style={{
        backgroundImage:
          'linear-gradient(var(--color-primaria-suave-2) 1px, transparent 1px), linear-gradient(90deg, var(--color-primaria-suave-2) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      <span className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 bg-superficie/80" />
      <span className="absolute inset-y-0 left-1/3 w-2 bg-superficie/80" />
      <span className={cn('relative inline-flex size-10 items-center justify-center rounded-full bg-primaria text-sobre-primaria shadow-ui', aoVivo && 'ring-4 ring-primaria/25')}>
        <MapPin className="size-5" />
      </span>
    </div>
  )
}

export function CartaoLocalizacao({ m }: { m: MensagemVista }) {
  const l = lerLocalizacao(m.dados)
  if (!l) return <p className="px-1 italic text-texto-2">📍 Localização</p>
  const titulo = l.aoVivo ? 'Localização em tempo real' : (l.nome ?? 'Localização')
  const detalhe = l.aoVivo ? (l.legenda ?? 'Última posição recebida') : (l.endereco ?? (l.nome ? null : `${l.latitude.toFixed(5)}, ${l.longitude.toFixed(5)}`))
  return (
    <div className="flex w-64 max-w-full flex-col gap-1.5" data-testid="cartao-localizacao">
      <MapaIlustrativo aoVivo={l.aoVivo} />
      <div className="px-1">
        <p className="flex items-center gap-1.5 text-[14px] font-medium leading-5">
          {l.aoVivo ? <Radio className="size-4 shrink-0 text-primaria-traco" aria-hidden /> : null}
          <span className="min-w-0 break-words">{titulo}</span>
        </p>
        {detalhe ? <p className="break-words text-[13px] leading-[17px] text-texto-2">{detalhe}</p> : null}
      </div>
      <a
        href={linkMapa(l)}
        target="_blank"
        rel="noopener noreferrer"
        className="mx-1 inline-flex h-9 items-center justify-center gap-1.5 rounded-[6px] border border-borda bg-superficie text-[13px] font-semibold text-primaria-texto hover:bg-superficie-2 focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:h-11"
      >
        Abrir no Google Maps <ExternalLink className="size-3.5" aria-hidden />
      </a>
    </div>
  )
}

/**
 * Contato compartilhado (um ou vários). "Abrir conversa" só com `aoAbrirConversa` (cargo com `conversas.iniciar`)
 * e com um número reconhecido.
 */
export function CartaoContato({
  m,
  aoAbrirConversa,
}: {
  m: MensagemVista
  aoAbrirConversa?: (numero: string, nome: string) => void
}) {
  const contatos = lerContatos(m.dados)
  if (contatos.length === 0) return <p className="px-1 italic text-texto-2">👤 {m.texto ?? 'Contato'}</p>
  return (
    <ul className="flex w-64 max-w-full flex-col divide-y divide-borda" data-testid="cartao-contato" aria-label="Contatos compartilhados">
      {contatos.map((c, i) => {
        const tel = c.telefones.find((t) => t.whatsapp && t.numero) ?? c.telefones.find((t) => t.numero) ?? c.telefones[0]
        const numero = tel?.numero ?? null
        return (
          <li key={i} className="flex flex-col gap-1.5 px-1 py-1.5 first:pt-0.5">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-hover text-texto-3">
                <UserRound className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium leading-5">{c.nome}</span>
                {tel ? (
                  <span className="block truncate text-[13px] tabular-nums text-texto-2">
                    {numero ? formatarTelefone(numero) : tel.exibicao}
                  </span>
                ) : null}
              </span>
            </div>
            {aoAbrirConversa && numero ? (
              <button
                type="button"
                onClick={() => aoAbrirConversa(numero, c.nome)}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[6px] border border-borda bg-superficie text-[13px] font-semibold text-primaria-texto hover:bg-superficie-2 focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:h-11"
              >
                <MessageCirclePlus className="size-4" aria-hidden /> Abrir conversa
              </button>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

/** Enquete só leitura: pergunta e opções (o voto é pelo WhatsApp). */
export function CartaoEnquete({ m }: { m: MensagemVista }) {
  const e = lerEnquete(m.dados, m.texto)
  if (!e) return <p className="px-1 italic text-texto-2">📊 Enquete</p>
  return (
    <div className="flex w-64 max-w-full flex-col gap-1.5 px-1" data-testid="cartao-enquete">
      <p className="flex items-center gap-1.5 text-[12px] font-medium text-texto-3">
        <ListChecks className="size-4" aria-hidden /> Enquete
      </p>
      <p className="break-words text-[14px] font-semibold leading-5">{e.pergunta}</p>
      <ul className="flex flex-col gap-1">
        {e.opcoes.map((o, i) => (
          <li key={i} className="flex min-h-8 items-center gap-2 rounded-[6px] bg-texto/5 px-2 py-1 text-[13px]">
            <span aria-hidden className={cn('size-3.5 shrink-0 border-2 border-borda-forte', e.multipla ? 'rounded-[3px]' : 'rounded-full')} />
            <span className="min-w-0 break-words">{o}</span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-bolha-meta">{e.multipla ? 'Várias respostas' : 'Uma resposta'} · votos só no WhatsApp</p>
    </div>
  )
}

/** Visualização única: só o aviso (o conteúdo não é baixado). */
export function AvisoVisualizacaoUnica({ m }: { m: MensagemVista }) {
  return (
    <p className="px-1 text-[14px]" data-testid="visualizacao-unica">
      <span className="font-medium">{ROTULO_VISUALIZACAO_UNICA[midiaVisualizacaoUnica(m.dados)]}</span>
      <span className="block text-[12px] text-texto-3">Abra no celular para ver</span>
    </p>
  )
}

/** Chamada perdida: mensagem de sistema centralizada, no estilo do separador de dia. */
export function MensagemChamada({ m }: { m: MensagemVista }) {
  const texto = `📞 Chamada de ${chamadaDeVideo(m.dados) ? 'vídeo' : 'voz'} perdida`
  return (
    <div data-mensagem-id={m.id} className="my-2 flex justify-center" role="status" aria-label={`${texto} às ${horaCurta(m.criado_em)}`}>
      <span className="rounded-full border border-borda bg-chat-pilula px-3 py-1 text-xs font-medium text-texto-2">
        {texto} · <time dateTime={m.criado_em}>{horaCurta(m.criado_em)}</time>
      </span>
    </div>
  )
}
