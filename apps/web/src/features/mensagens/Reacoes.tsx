import { useState } from 'react'
import { Plus, SmilePlus } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { PainelEmoji } from '../emoji/SeletorEmoji'
import { REACOES_RAPIDAS, type ReacoesMensagem } from './hooks-reacoes'

/**
 * Botão de reagir ao lado da bolha (aparece no hover e no foco; no toque fica escondido e o toque
 * longo na bolha abre o `MenuToqueBolha`): 6 reações rápidas e "+" para o seletor completo.
 * Escolher a reação que já é a do CRM remove.
 */
export function BotaoReagir({
  saida,
  atual,
  desabilitado,
  aoReagir,
}: {
  saida: boolean
  /** Emoji da reação atual do CRM nesta mensagem. */
  atual?: string
  desabilitado?: boolean
  aoReagir: (emoji: string) => void
}) {
  const [aberto, setAberto] = useState(false)
  const [completo, setCompleto] = useState(false)

  function escolher(emoji: string) {
    aoReagir(emoji === atual ? '' : emoji)
    setAberto(false)
    setCompleto(false)
  }

  return (
    <Popover
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v)
        if (!v) setCompleto(false)
      }}
    >
      <PopoverTrigger
        disabled={desabilitado}
        aria-label={desabilitado ? 'Reagir (aguardando confirmação do WhatsApp)' : 'Reagir'}
        title={desabilitado ? 'Aguardando confirmação do WhatsApp' : undefined}
        className={cn(
          'absolute top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full border border-borda bg-superficie text-texto-3 opacity-0 shadow-bolha hover:text-texto focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-foco group-hover:opacity-100 disabled:cursor-not-allowed disabled:group-hover:opacity-50 data-[state=open]:opacity-100 max-md:hidden pointer-coarse:hidden',
          saida ? 'right-full mr-1.5' : 'left-full ml-1.5',
        )}
      >
        <SmilePlus className="size-4" aria-hidden />
      </PopoverTrigger>
      <PopoverContent side="top" align={saida ? 'end' : 'start'} className={cn('p-1', completo ? 'w-[min(352px,calc(100vw-16px))] p-0' : 'w-auto rounded-full')}>
        <EscolherReacao atual={atual} completo={completo} aoAbrirCompleto={() => setCompleto(true)} aoEscolher={escolher} />
      </PopoverContent>
    </Popover>
  )
}

/** As 6 reações rápidas e "+" (que troca para o seletor completo). Usado no botão e no menu de toque. */
export function EscolherReacao({
  atual,
  completo,
  aoAbrirCompleto,
  aoEscolher,
  desabilitado,
}: {
  atual?: string
  completo: boolean
  aoAbrirCompleto: () => void
  aoEscolher: (emoji: string) => void
  desabilitado?: boolean
}) {
  if (completo) return <PainelEmoji aoEscolher={aoEscolher} />
  return (
    <div className="flex items-center gap-0.5" role="group" aria-label="Reações rápidas">
      {REACOES_RAPIDAS.map((e) => (
        <button
          key={e}
          type="button"
          disabled={desabilitado}
          aria-label={`Reagir com ${e}`}
          aria-pressed={e === atual}
          onClick={() => aoEscolher(e)}
          className={cn(
            'inline-flex size-9 items-center justify-center rounded-full text-[22px] leading-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco disabled:opacity-50 pointer-coarse:size-11',
            e === atual && 'bg-primaria-suave',
          )}
        >
          {e}
        </button>
      ))}
      <button
        type="button"
        disabled={desabilitado}
        aria-label="Mais emojis"
        onClick={aoAbrirCompleto}
        className="inline-flex size-9 items-center justify-center rounded-full text-texto-2 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco disabled:opacity-50 pointer-coarse:size-11"
      >
        <Plus className="size-4" aria-hidden />
      </button>
    </div>
  )
}

/** Chips das reações abaixo da bolha, no canto (lead e CRM). Clicar na do CRM remove. */
export function ChipsReacoes({
  reacoes,
  saida,
  aoRemover,
}: {
  reacoes?: ReacoesMensagem
  saida: boolean
  aoRemover?: () => void
}) {
  if (!reacoes?.lead && !reacoes?.usuario) return null
  const chip =
    'inline-flex h-6 min-w-7 items-center justify-center rounded-full border border-borda bg-superficie px-1.5 text-[15px] leading-none shadow-bolha'
  return (
    <div className={cn('relative z-[1] -mt-1.5 flex gap-1 px-2', saida ? 'self-end' : 'self-start')}>
      {reacoes.lead ? (
        <span className={chip} role="img" aria-label={`Reação do lead: ${reacoes.lead.emoji}`}>
          {reacoes.lead.emoji}
        </span>
      ) : null}
      {reacoes.usuario ? (
        aoRemover ? (
          <button
            type="button"
            onClick={aoRemover}
            aria-label={`Sua reação: ${reacoes.usuario.emoji}. Remover`}
            title="Remover reação"
            className={cn(chip, 'border-primaria/40 bg-primaria-suave hover:bg-primaria-suave-2 focus-visible:outline-2 focus-visible:outline-foco')}
          >
            {reacoes.usuario.emoji}
          </button>
        ) : (
          <span className={chip} role="img" aria-label={`Reação do CRM: ${reacoes.usuario.emoji}`}>
            {reacoes.usuario.emoji}
          </span>
        )
      ) : null}
    </div>
  )
}
