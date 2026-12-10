import { useState, type ReactNode } from 'react'
import { Briefcase, Copy, Reply, Star } from 'lucide-react'
import { toast } from 'sonner'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { EscolherReacao } from './Reacoes'

const ITEM =
  'flex h-11 w-full items-center gap-2.5 rounded-[6px] px-2.5 text-left text-sm text-texto hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-texto-3'

/**
 * Menu do toque longo na bolha (celular e telas de toque, onde os botões do hover ficam escondidos):
 * reações rápidas e "+", "Responder", "Salvar no negócio" e "Copiar texto". Ancorado na bolha (`children`).
 */
export function MenuToqueBolha({
  aberto,
  aoMudar,
  saida,
  children,
  reacaoAtual,
  aoReagir,
  aoResponder,
  texto,
  aguardandoWhatsApp,
  favorita,
  aoFavoritar,
  aoSalvarNoNegocio,
}: {
  aberto: boolean
  aoMudar: (v: boolean) => void
  saida: boolean
  /** A bolha, que serve de âncora. */
  children: ReactNode
  reacaoAtual?: string
  aoReagir?: (emoji: string) => void
  aoResponder?: () => void
  /** Texto (ou legenda) para "Copiar texto". */
  texto?: string | null
  /** Mensagem sem id do WhatsApp: reagir e responder ficam desabilitados. */
  aguardandoWhatsApp?: boolean
  /** Figurinha: está nas favoritas (o item vira "Remover das favoritas"). */
  favorita?: boolean
  /** Figurinha: "Favoritar figurinha". */
  aoFavoritar?: () => void
  /** Documento ou imagem: "Salvar no negócio". */
  aoSalvarNoNegocio?: () => void
}) {
  const [completo, setCompleto] = useState(false)

  function fechar() {
    aoMudar(false)
    setCompleto(false)
  }

  async function copiar() {
    fechar()
    try {
      await navigator.clipboard.writeText(texto ?? '')
      toast.success('Texto copiado')
    } catch {
      toast.error('Não foi possível copiar o texto.')
    }
  }

  return (
    <Popover
      open={aberto}
      onOpenChange={(v) => {
        aoMudar(v)
        if (!v) setCompleto(false)
      }}
    >
      <PopoverAnchor asChild>{children}</PopoverAnchor>
      <PopoverContent
        side="top"
        align={saida ? 'end' : 'start'}
        collisionPadding={8}
        aria-label="Ações da mensagem"
        // Aberto pelo toque: sem foco automático no primeiro emoji (o anel de foco pareceria uma seleção).
        onOpenAutoFocus={(e) => e.preventDefault()}
        className={cn('flex flex-col gap-1', completo ? 'w-[min(352px,calc(100vw-16px))] p-0' : 'w-auto p-1')}
      >
        {aoReagir ? (
          <div className={cn(!completo && 'border-b border-borda pb-1')}>
            <EscolherReacao
              atual={reacaoAtual}
              completo={completo}
              desabilitado={aguardandoWhatsApp}
              aoAbrirCompleto={() => setCompleto(true)}
              aoEscolher={(emoji) => {
                aoReagir(emoji === reacaoAtual ? '' : emoji)
                fechar()
              }}
            />
          </div>
        ) : null}
        {completo ? null : (
          <div className="flex flex-col">
            {aguardandoWhatsApp && (aoReagir || aoResponder) ? (
              <p className="px-2.5 py-1 text-xs text-texto-3">Aguardando confirmação do WhatsApp</p>
            ) : null}
            {aoResponder ? (
              <button
                type="button"
                className={ITEM}
                disabled={aguardandoWhatsApp}
                onClick={() => {
                  fechar()
                  aoResponder()
                }}
              >
                <Reply aria-hidden /> Responder
              </button>
            ) : null}
            {aoFavoritar ? (
              <button
                type="button"
                className={ITEM}
                onClick={() => {
                  fechar()
                  aoFavoritar()
                }}
              >
                <Star aria-hidden /> {favorita ? 'Remover das favoritas' : 'Favoritar figurinha'}
              </button>
            ) : null}
            {aoSalvarNoNegocio ? (
              <button
                type="button"
                className={ITEM}
                onClick={() => {
                  fechar()
                  aoSalvarNoNegocio()
                }}
              >
                <Briefcase aria-hidden /> Salvar no negócio
              </button>
            ) : null}
            {texto?.trim() ? (
              <button type="button" className={ITEM} onClick={() => void copiar()}>
                <Copy aria-hidden /> Copiar texto
              </button>
            ) : null}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
