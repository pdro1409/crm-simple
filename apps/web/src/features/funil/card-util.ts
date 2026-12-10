import type { SyntheticEvent } from 'react'
import { tempoCurto } from '@/lib/formato'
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

/** "Último contato há 3h", "Último contato ontem", "Último contato em 8 dez" ou "Sem contato". */
export function rotuloUltimoContato(ultimo: string | null | undefined, agora: Date): string {
  const t = tempoCurto(ultimo, agora)
  if (!t) return 'Sem contato'
  if (t === 'agora' || t === 'ontem') return `Último contato ${t}`
  if (/^\d+[mhd]$/.test(t)) return `Último contato há ${t}`
  return `Último contato em ${t}`
}
