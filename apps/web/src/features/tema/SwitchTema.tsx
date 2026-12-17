import { DropdownMenu as M } from 'radix-ui'
import { Moon, Sun } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { useTema } from './useTema'

const ROTULO = 'Tema escuro'

/**
 * Trilho do switch (44 × 24 px) com a bolinha que desliza em ~200 ms; sol e lua trocam com rotação e escala.
 * Só visual (`aria-hidden`): quem anuncia o estado é o botão ou o item de menu em volta.
 */
function TrilhoTema({ escuro }: { escuro: boolean }) {
  const icone = 'absolute inset-0 m-auto size-4 transition-[rotate,scale,opacity] duration-200 ease-out motion-reduce:transition-none'
  return (
    <span aria-hidden className="relative inline-block h-6 w-11 shrink-0 rounded-full bg-borda-forte">
      <span
        className={cn(
          'absolute left-0.5 top-0.5 size-5 rounded-full bg-superficie shadow-ui transition-transform duration-200 ease-out motion-reduce:transition-none',
          escuro && 'translate-x-5',
        )}
      >
        <Sun className={cn(icone, 'text-aviso-texto', escuro ? '-rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100')} />
        <Moon className={cn(icone, 'text-primaria-texto', escuro ? 'rotate-0 scale-100 opacity-100' : 'rotate-90 scale-0 opacity-0')} />
      </span>
    </span>
  )
}

/** Switch sol/lua (`role="switch"`, rótulo "Tema escuro"). Alvo de 44 × 32 px; 44 × 44 px no toque. */
export function SwitchTema({ className, onClick, ...props }: Omit<ComponentProps<'button'>, 'role'>) {
  const { efetivo, alternar } = useTema()
  const escuro = efetivo === 'escuro'
  return (
    <button
      type="button"
      {...props}
      role="switch"
      aria-checked={escuro}
      aria-label={ROTULO}
      onClick={(e) => {
        onClick?.(e)
        alternar()
      }}
      className={cn(
        'inline-flex h-8 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco pointer-coarse:h-11',
        className,
      )}
    >
      <TrilhoTema escuro={escuro} />
    </button>
  )
}

/** O mesmo switch como item do menu da conta (celular): `menuitemcheckbox`, o menu continua aberto. */
export function ItemMenuTema() {
  const { efetivo, alternar } = useTema()
  const escuro = efetivo === 'escuro'
  return (
    <M.CheckboxItem
      checked={escuro}
      onSelect={(e) => {
        e.preventDefault()
        alternar()
      }}
      className="flex h-8 cursor-default select-none items-center gap-2 rounded-[6px] px-2 text-sm outline-none data-[highlighted]:bg-hover pointer-coarse:h-11"
    >
      <span className="flex-1">{ROTULO}</span>
      <TrilhoTema escuro={escuro} />
    </M.CheckboxItem>
  )
}

/** "Usar o tema do sistema", em Meu perfil: só aparece quando há escolha salva. */
export function LinkTemaDoSistema() {
  const { preferencia, usarSistema } = useTema()
  if (preferencia === 'sistema') return null
  return (
    <button
      type="button"
      onClick={usarSistema}
      className="inline-flex h-8 items-center rounded-[6px] text-[13px] font-medium text-primaria-texto underline underline-offset-2 hover:text-texto focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:h-11"
    >
      Usar o tema do sistema
    </button>
  )
}
