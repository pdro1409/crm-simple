import type { SyntheticEvent } from 'react'
import { cn } from '@/lib/utils'

/** Botões dentro do card: não abrem a conversa (clique) nem começam o arrasto (ponteiro). */
export const parar = (e: SyntheticEvent) => e.stopPropagation()
export const bloquear = { onClick: parar, onPointerDown: parar, onMouseDown: parar, onTouchStart: parar }

/** Botão de ícone do card: 32 px no desktop, 44 px no toque, foco visível. */
export const ESTILO_ICONE_CARD = cn(
  'relative inline-flex size-8 shrink-0 items-center justify-center rounded-ui text-texto-3 transition-colors pointer-coarse:size-11',
  'hover:bg-hover hover:text-texto data-[state=open]:bg-hover data-[state=open]:text-texto',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
  'disabled:pointer-events-none disabled:opacity-40',
)

/** Link azul sublinhado do card (exceção visual do funil), com área de toque ampliada e foco visível. */
export const ESTILO_LINK_CARD = cn(
  'relative min-w-0 truncate rounded-sm text-left text-primaria-traco underline underline-offset-2 hover:text-primaria-traco-hover',
  'after:absolute after:-inset-x-1 after:-inset-y-1.5 pointer-coarse:after:-inset-y-3',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
)
