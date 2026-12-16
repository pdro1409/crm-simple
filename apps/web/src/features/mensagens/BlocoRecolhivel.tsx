import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'

/**
 * Seção da ficha do lead (e do painel do negócio): título em 15 px semibold e chevron à direita
 * (`ChevronDown` aberto, `ChevronRight` fechado). O cabeçalho inteiro é o botão que abre e recolhe o conteúdo.
 * `acao` fica ao lado do botão (fora dele), para um botão-ícone como o filtro do Histórico.
 */
export function BlocoRecolhivel({
  titulo,
  children,
  inicialAberto = true,
  extra,
  acao,
}: {
  titulo: string
  children: ReactNode
  inicialAberto?: boolean
  /** Texto curto ao lado do título (ex.: contagem). */
  extra?: ReactNode
  /** Botão à direita do cabeçalho, antes do chevron (ex.: filtro). */
  acao?: ReactNode
}) {
  const [aberto, setAberto] = useState(inicialAberto)
  const id = useId()
  const Chevron = aberto ? ChevronDown : ChevronRight
  return (
    <section className="border-b border-borda last:border-b-0" aria-labelledby={`${id}-titulo`}>
      <div className="flex items-center">
        <h3 className="m-0 min-w-0 flex-1">
          <button
            type="button"
            id={`${id}-titulo`}
            aria-expanded={aberto}
            aria-controls={`${id}-conteudo`}
            onClick={() => setAberto((v) => !v)}
            className="flex min-h-12 w-full min-w-0 items-center gap-2 py-3 pl-5 pr-3 text-left hover:bg-superficie-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco"
          >
            <span className="truncate text-[15px] font-semibold text-texto">{titulo}</span>
            {extra ? <span className="shrink-0 text-xs tabular-nums text-texto-3">{extra}</span> : null}
            {acao ? null : <Chevron aria-hidden className="ml-auto size-4 shrink-0 text-texto-2" />}
          </button>
        </h3>
        {acao ? (
          <div className="flex shrink-0 items-center gap-0.5 pr-3">
            {acao}
            <button
              type="button"
              tabIndex={-1}
              aria-hidden
              onClick={() => setAberto((v) => !v)}
              className="inline-flex size-8 items-center justify-center rounded-ui text-texto-2 hover:bg-hover pointer-coarse:size-11"
            >
              <Chevron className="size-4" />
            </button>
          </div>
        ) : null}
      </div>
      <div id={`${id}-conteudo`} hidden={!aberto} className="px-5 pb-4">
        {children}
      </div>
    </section>
  )
}
