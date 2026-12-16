import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { rotuloAviso } from './linha-avisos'

/**
 * Aviso do sistema no meio do chat, em pílula cinza central: "quarta-feira 15:00 - **Atendente Teste** finalizou o
 * atendimento #14803". O conteúdo vem pronto (o nome em `font-semibold` fica por conta de quem monta); o ícone, se
 * houver, é um lucide em contorno de 14 px.
 */
export function AvisoSistema({
  data,
  conteudo,
  icone,
  className,
}: {
  /** Quando aconteceu (ISO): vira "dia-da-semana HH:mm" antes do texto. */
  data: string
  /** Texto do aviso; o nome de quem fez vai em `<strong className="font-semibold">`. */
  conteudo: ReactNode
  icone?: ReactNode
  className?: string
}) {
  const quando = rotuloAviso(data)
  return (
    <div className={cn('my-2 flex justify-center px-2', className)} data-testid="aviso-sistema">
      <span className="inline-flex max-w-[min(100%,36rem)] items-center gap-1.5 rounded-full border border-borda bg-superficie-2 px-3 py-1 text-center text-[12.5px] leading-[18px] text-texto-2 [&_svg]:size-3.5 [&_svg]:shrink-0">
        {icone ? <span aria-hidden className="inline-flex">{icone}</span> : null}
        <span className="min-w-0">
          {quando ? (
            <>
              <time dateTime={data}>{quando}</time>
              {' - '}
            </>
          ) : null}
          {conteudo}
        </span>
      </span>
    </div>
  )
}
