import { cn } from '@/lib/utils'

/** Monograma "A" branco num quadrado azul arredondado (o mesmo do favicon). */
export function Monograma({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn('size-8 shrink-0', className)}>
      <rect width="32" height="32" rx="8" className="fill-primaria" />
      <path className="fill-sobre-primaria" fillRule="evenodd" d="M13.6 7h4.8L25 25h-4l-1.4-4h-7.2L11 25H7zm-.1 11h5L16 11z" />
    </svg>
  )
}

/**
 * Logo do Atendy CRM. `texto`: "nenhum" (só o monograma), "curto" ("Atendy") ou "completo" ("Atendy CRM").
 * Num fundo azul, use `sobreAzul` (monograma claro e texto branco).
 */
export function Logo({
  texto = 'completo',
  sobreAzul = false,
  className,
  classeMonograma,
}: {
  texto?: 'nenhum' | 'curto' | 'completo'
  sobreAzul?: boolean
  className?: string
  classeMonograma?: string
}) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)} aria-label={texto === 'nenhum' ? 'Atendy CRM' : undefined}>
      {sobreAzul ? (
        <svg viewBox="0 0 32 32" aria-hidden className={cn('size-8 shrink-0', classeMonograma)}>
          <rect width="32" height="32" rx="8" className="fill-sobre-primaria" />
          <path className="fill-primaria" fillRule="evenodd" d="M13.6 7h4.8L25 25h-4l-1.4-4h-7.2L11 25H7zm-.1 11h5L16 11z" />
        </svg>
      ) : (
        <Monograma className={classeMonograma} />
      )}
      {texto !== 'nenhum' ? (
        <span className={cn('text-[15px] font-semibold tracking-tight', sobreAzul ? 'text-sobre-primaria' : 'text-texto')}>
          Atendy
          {texto === 'completo' ? <span className={cn('ml-1 font-medium', sobreAzul ? 'text-marca-texto' : 'text-texto-3')}>CRM</span> : null}
        </span>
      ) : null}
    </span>
  )
}
