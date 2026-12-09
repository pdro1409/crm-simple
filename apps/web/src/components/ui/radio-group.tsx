import { RadioGroup as R } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function RadioGroup({ className, ...props }: ComponentProps<typeof R.Root>) {
  return <R.Root className={cn('flex flex-col gap-2', className)} {...props} />
}

/** Bolinha do radio (16 px), com área de clique pelo rótulo. */
export function RadioGroupItem({ className, ...props }: ComponentProps<typeof R.Item>) {
  return (
    <R.Item
      className={cn(
        'inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-borda-forte bg-superficie transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-primaria',
        className,
      )}
      {...props}
    >
      <R.Indicator className="block size-2 rounded-full bg-primaria" />
    </R.Item>
  )
}

/**
 * Opção em cartão: radio + rótulo + descrição de uma linha. O cartão inteiro é o rótulo (alvo grande).
 * Selecionado: borda e fundo azul suave.
 */
export function OpcaoRadio({
  valor,
  id,
  rotulo,
  descricao,
  icone,
  className,
}: {
  valor: string
  id: string
  rotulo: string
  descricao?: ReactNode
  icone?: ReactNode
  className?: string
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        'flex min-h-11 cursor-pointer items-start gap-3 rounded-ui border border-borda bg-superficie px-3 py-2.5 transition-colors hover:border-borda-forte has-[[data-state=checked]]:border-primaria/50 has-[[data-state=checked]]:bg-primaria-suave',
        className,
      )}
    >
      <RadioGroupItem value={valor} id={id} className="mt-0.5" />
      {icone ? <span className="mt-px shrink-0 text-texto-2 [&_svg]:size-4">{icone}</span> : null}
      <span className="min-w-0">
        <span className="block text-[13px] font-medium leading-5 text-texto">{rotulo}</span>
        {descricao ? <span className="block text-xs leading-4 text-texto-2">{descricao}</span> : null}
      </span>
    </label>
  )
}
