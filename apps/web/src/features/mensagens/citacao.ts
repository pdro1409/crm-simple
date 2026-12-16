import { createContext, useContext, useRef, useState, type CSSProperties, type TouchEvent } from 'react'
import type { Mensagem } from '@/lib/tipos'

/**
 * Resposta com citação ("Responder" do WhatsApp): regras puras, contexto da conversa e o gesto de
 * deslizar. Os componentes (bloco citado, faixa e botão) ficam em `BlocoCitado.tsx`. A borda segue o WhatsApp: `primaria` para "Você" (enviadas) e um tom
 * por remetente para o lead, da paleta das etapas, sem os azuis (que são de "Você").
 */

/** O que a citação precisa da mensagem citada. */
export type MensagemCitavel = Pick<
  Mensagem,
  'id' | 'direcao' | 'tipo' | 'texto' | 'midia_nome' | 'enviado_por' | 'assinatura' | 'externo_id'
>

/** Trecho da mensagem citada: texto, legenda ou "📷 Foto", "🎤 Áudio", "📄 nome.pdf". */
export function resumoMensagem(m: Pick<Mensagem, 'tipo' | 'texto' | 'midia_nome'>): string {
  const texto = m.texto?.trim() || null
  switch (m.tipo) {
    case 'texto':
      return texto ?? ''
    case 'imagem':
      return `📷 ${texto ?? 'Foto'}`
    case 'video':
      return `🎬 ${texto ?? 'Vídeo'}`
    case 'audio':
      return '🎤 Áudio'
    case 'documento':
      return `📄 ${m.midia_nome || texto || 'Documento'}`
    case 'figurinha':
      return '🏷️ Figurinha'
    case 'localizacao':
      return `📍 ${texto ?? 'Localização'}`
    case 'contato':
      return `👤 ${texto ?? 'Contato'}`
    case 'enquete':
      return `📊 ${texto ?? 'Enquete'}`
    case 'visualizacao_unica':
      return '📷 Visualização única'
    case 'chamada':
      return '📞 Chamada'
    default:
      return texto ?? 'Mensagem'
  }
}

/**
 * Tons do lead, da paleta nomeada das etapas (`--color-etapa-<nome>`), sem os azuis (que são de "Você").
 * Antes eram `etapa-2`…`etapa-9`, tokens que deixaram de existir quando a paleta ganhou nomes.
 */
const TONS_LEAD = ['violeta', 'ambar', 'ciano', 'rosa', 'laranja', 'teal', 'roxo'] as const

export function corCitacao(voce: boolean, semente: string): string {
  if (voce) return 'var(--color-primaria)'
  let h = 0
  for (let i = 0; i < semente.length; i++) h = (h * 31 + semente.charCodeAt(i)) | 0
  return `var(--color-etapa-${TONS_LEAD[Math.abs(h) % TONS_LEAD.length]})`
}

/** Quem é quem na conversa: o lead, eu e os outros atendentes. */
export type AutoriaCitacao = {
  leadId: string
  nomeLead: string
  euId: string
  nomeMembro: (usuarioId: string) => string | null
}

export type ContextoCitacao = AutoriaCitacao & {
  /** Mensagens carregadas da conversa, por id. */
  porId: Map<string, Mensagem>
  /** Rola até a mensagem (carregando páginas antigas, se preciso) e a destaca. */
  irPara: (mensagemId: string) => void
  /** Mensagem destacada agora (depois de clicar numa citação). */
  destacada: string | null
}

const Contexto = createContext<ContextoCitacao | null>(null)
export const ProvedorCitacao = Contexto.Provider
export const useContextoCitacao = () => useContext(Contexto)

/** Autor mostrado na citação: "Você" (ou o atendente que enviou) e o nome do lead nas recebidas. */
export function autorCitacao(m: Pick<Mensagem, 'direcao' | 'enviado_por' | 'assinatura'>, ctx: AutoriaCitacao) {
  if (m.direcao === 'entrada') return { nome: ctx.nomeLead, voce: false }
  if (!m.enviado_por || m.enviado_por === ctx.euId) return { nome: 'Você', voce: true }
  return { nome: ctx.nomeMembro(m.enviado_por) ?? m.assinatura ?? 'Você', voce: true }
}

/** Faixa da citação já pronta para mostrar (caixa de envio). */
export type Respondendo = { mensagemId: string; nome: string; trecho: string; cor: string }

export function montarRespondendo(m: MensagemCitavel, ctx: AutoriaCitacao): Respondendo {
  const autor = autorCitacao(m, ctx)
  return { mensagemId: m.id, nome: autor.nome, trecho: resumoMensagem(m), cor: corCitacao(autor.voce, ctx.leadId) }
}

/** Distância (px) do deslize para a direita que dispara "Responder". */
const LIMIAR_DESLIZE = 64

/** Deslizar a bolha para a direita (toque) responde. Deslize mais vertical que horizontal é rolagem. */
export function useDeslizarParaResponder(aoResponder: (() => void) | undefined) {
  const inicio = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null)
  const [dx, setDx] = useState(0)
  if (!aoResponder) return { handlers: {}, estilo: undefined }

  const handlers = {
    onTouchStart: (e: TouchEvent) => {
      const t = e.touches[0]
      if (t) inicio.current = { x: t.clientX, y: t.clientY, horizontal: null }
    },
    onTouchMove: (e: TouchEvent) => {
      const t = e.touches[0]
      const i = inicio.current
      if (!t || !i) return
      const x = t.clientX - i.x
      const y = t.clientY - i.y
      if (i.horizontal === null && (Math.abs(x) > 8 || Math.abs(y) > 8)) i.horizontal = Math.abs(x) > Math.abs(y)
      if (i.horizontal) setDx(Math.max(0, Math.min(x, LIMIAR_DESLIZE * 1.4)))
    },
    onTouchEnd: () => {
      if (dx >= LIMIAR_DESLIZE) aoResponder()
      inicio.current = null
      setDx(0)
    },
  }
  const estilo: CSSProperties | undefined = dx
    ? { transform: `translateX(${dx}px)` }
    : { transition: 'transform 150ms ease-out' }
  return { handlers, estilo }
}
