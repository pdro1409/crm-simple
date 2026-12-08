import { useId, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

/** Seção do painel do lead: o cabeçalho inteiro é o botão que abre e recolhe o conteúdo. */
export function BlocoRecolhivel({
  titulo,
  children,
  inicialAberto = true,
  extra,
}: {
  titulo: string
  children: ReactNode
  inicialAberto?: boolean
  /** Texto curto ao lado do título (ex.: contagem). */
  extra?: ReactNode
}) {
  const [aberto, setAberto] = useState(inicialAberto)
  const id = useId()
  return (
    <section className="border-b border-borda last:border-b-0" aria-labelledby={`${id}-titulo`}>
      <h3 className="m-0">
        <button
          type="button"
          id={`${id}-titulo`}
          aria-expanded={aberto}
          aria-controls={`${id}-conteudo`}
          onClick={() => setAberto((v) => !v)}
          className="flex min-h-11 w-full items-center gap-2 px-5 py-2.5 text-left hover:bg-superficie-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco"
        >
          <span className="text-xs font-medium uppercase tracking-[0.08em] text-texto-3">{titulo}</span>
          {extra ? <span className="text-xs tabular-nums text-texto-3">{extra}</span> : null}
          <ChevronDown
            aria-hidden
            className={cn('ml-auto size-4 shrink-0 text-texto-3', !aberto && '-rotate-90')}
          />
        </button>
      </h3>
      <div id={`${id}-conteudo`} hidden={!aberto} className="px-5 pb-4">
        {children}
      </div>
    </section>
  )
}
