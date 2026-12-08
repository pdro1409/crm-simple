import { useEffect } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { abaElegivel, idAba } from './destinos'
import type { FunilComEtapas } from './hooks-funis'
import type { CardLead } from './hooks-quadro'
import { useRolagemHorizontal } from './rolagem'

/**
 * Abas sublinhadas, uma por funil, com contagem. Rolam na horizontal com setas.
 * Durante o arrasto, cada aba de outro funil vira alvo: soltar ali move o lead para a primeira etapa.
 */
export function AbasFunil({
  funis,
  ativoId,
  contagens,
  arrastando,
  aoEscolher,
}: {
  funis: FunilComEtapas[]
  ativoId: string | null
  contagens: Record<string, number> | undefined
  arrastando: CardLead | null
  aoEscolher: (id: string) => void
}) {
  const { ref, pontas, rolar } = useRolagemHorizontal<HTMLDivElement>()

  // A aba ativa sempre entra na área visível.
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [ativoId, funis.length, ref])

  return (
    <div className="flex min-w-0 items-stretch border-b border-borda bg-superficie px-2">
      <SetaAbas lado={-1} visivel={pontas.esquerda || pontas.direita} desabilitada={!pontas.esquerda} aoClicar={rolar} />
      <div
        ref={ref}
        role="tablist"
        aria-label="Funis"
        className="flex min-w-0 flex-1 items-stretch gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {funis.map((f) => (
          <Aba
            key={f.id}
            funil={f}
            ativo={f.id === ativoId}
            total={contagens?.[f.id]}
            arrastando={arrastando}
            aoEscolher={aoEscolher}
          />
        ))}
      </div>
      <SetaAbas lado={1} visivel={pontas.esquerda || pontas.direita} desabilitada={!pontas.direita} aoClicar={rolar} />
    </div>
  )
}

function SetaAbas({
  lado,
  visivel,
  desabilitada,
  aoClicar,
}: {
  lado: -1 | 1
  visivel: boolean
  desabilitada: boolean
  aoClicar: (lado: -1 | 1) => void
}) {
  if (!visivel) return null
  return (
    <Button
      variant="fantasma"
      tamanho="icone-sm"
      aria-label={lado < 0 ? 'Ver funis anteriores' : 'Ver mais funis'}
      disabled={desabilitada}
      onClick={() => aoClicar(lado)}
      className="my-auto"
    >
      {lado < 0 ? <ChevronLeft /> : <ChevronRight />}
    </Button>
  )
}

function Aba({
  funil,
  ativo,
  total,
  arrastando,
  aoEscolher,
}: {
  funil: FunilComEtapas
  ativo: boolean
  total: number | undefined
  arrastando: CardLead | null
  aoEscolher: (id: string) => void
}) {
  const elegivel = Boolean(arrastando && abaElegivel(funil, arrastando))
  const { setNodeRef, isOver } = useDroppable({ id: idAba(funil.id), disabled: !elegivel })

  return (
    <button
      ref={setNodeRef}
      type="button"
      role="tab"
      aria-selected={ativo}
      title={funil.nome}
      onClick={() => aoEscolher(funil.id)}
      data-alvo={elegivel ? (isOver ? 'sobre' : 'elegivel') : undefined}
      className={cn(
        'relative -mb-px inline-flex min-h-12 max-w-64 shrink-0 items-center gap-2 rounded-t-[5px] border-b-2 px-3 text-[13px] font-semibold transition-colors',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco',
        ativo ? 'border-primaria text-primaria' : 'border-transparent text-texto-2 hover:text-texto',
        elegivel && 'outline-2 -outline-offset-4 outline-dashed outline-primaria',
        elegivel && isOver && 'bg-primaria-suave ring-2 ring-primaria ring-inset outline-none',
      )}
    >
      <span className="truncate">{funil.nome}</span>
      <span
        aria-label={total === undefined ? undefined : `${total} ${total === 1 ? 'lead' : 'leads'}`}
        className={cn(
          'inline-flex h-5 min-w-[22px] shrink-0 items-center justify-center rounded-[5px] px-1.5 text-[11px] tabular-nums',
          ativo ? 'bg-primaria-suave text-primaria' : 'bg-hover text-texto-2',
        )}
      >
        {total ?? '–'}
      </span>
    </button>
  )
}
