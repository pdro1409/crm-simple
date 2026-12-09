import { useRef, useState, type ElementType } from 'react'
import { Tooltip as T } from 'radix-ui'
import { CirclePause, PencilLine, TriangleAlert } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { StatusAutomacao } from './tipos'

/** Texto de uma linha que, quando cortado, mostra o texto inteiro numa dica (hover e foco). */
export function TextoTruncado({
  texto,
  className,
  como: Como = 'span',
}: {
  texto: string
  className?: string
  como?: ElementType
}) {
  const ref = useRef<HTMLElement>(null)
  const [aberto, setAberto] = useState(false)
  const cortado = () => {
    const el = ref.current
    return Boolean(el && el.scrollWidth > el.clientWidth + 1)
  }
  return (
    <T.Root open={aberto} onOpenChange={(v) => setAberto(v && cortado())}>
      <T.Trigger asChild>
        <Como ref={ref} className={cn('block min-w-0 truncate', className)}>
          {texto}
        </Como>
      </T.Trigger>
      <T.Portal>
        <T.Content
          side="top"
          align="start"
          sideOffset={6}
          className="z-50 max-w-sm rounded-[6px] bg-dica px-2 py-1 text-xs font-medium text-sobre-dica shadow-flutuante animate-in fade-in-0 zoom-in-95"
        >
          {texto}
        </T.Content>
      </T.Portal>
    </T.Root>
  )
}

export function BadgeStatus({ status }: { status: StatusAutomacao }) {
  if (status === 'ativa')
    return (
      <Badge tom="sucesso">
        <span aria-hidden className="size-1.5 rounded-full bg-sucesso" />
        Ativa
      </Badge>
    )
  if (status === 'pausada')
    return (
      <Badge tom="neutro">
        <CirclePause aria-hidden /> Pausada
      </Badge>
    )
  return <Badge tom="contorno">Rascunho</Badge>
}

export function BadgeRevisao() {
  return (
    <Badge tom="aviso">
      <TriangleAlert aria-hidden /> Precisa de revisão
    </Badge>
  )
}

export function BadgeNaoPublicadas({ className }: { className?: string }) {
  return (
    <Badge tom="primaria" className={className}>
      <PencilLine aria-hidden /> Alterações não publicadas
    </Badge>
  )
}
