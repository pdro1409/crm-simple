import { useEffect, useRef } from 'react'
import { AvatarMembro } from '@/components/avatar-membro'
import { cn } from '@/lib/utils'
import { idOpcaoMencao, type Mencionavel } from './mencoes'

/**
 * Lista de quem pode ser mencionado, aberta acima do campo ao digitar "@". O foco fica no campo
 * (`aria-activedescendant` aponta a opção ativa); clique ou toque escolhe.
 */
export function ListaMencionaveis({
  id,
  opcoes,
  ativa,
  aoEscolher,
  aoPassar,
}: {
  id: string
  opcoes: readonly Mencionavel[]
  ativa: number
  aoEscolher: (m: Mencionavel) => void
  aoPassar: (i: number) => void
}) {
  const lista = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const el = lista.current?.querySelector<HTMLElement>(`#${CSS.escape(idOpcaoMencao(id, ativa))}`)
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [id, ativa])

  return (
    <ul
      ref={lista}
      id={id}
      role="listbox"
      aria-label="Mencionar"
      className="absolute inset-x-2 bottom-full z-30 mb-1 max-h-60 overflow-y-auto rounded-ui border border-borda bg-superficie p-1 shadow-flutuante sm:right-auto sm:w-72"
    >
      {opcoes.map((m, i) => (
        <li
          key={m.usuario_id}
          id={idOpcaoMencao(id, i)}
          role="option"
          aria-selected={i === ativa}
          // Não tira o foco do campo.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => aoEscolher(m)}
          onMouseMove={() => i !== ativa && aoPassar(i)}
          className={cn(
            'flex min-h-9 cursor-pointer items-center gap-2 rounded-[6px] px-2 py-1.5 text-[13px] pointer-coarse:min-h-11',
            i === ativa && 'bg-hover',
          )}
        >
          <AvatarMembro membro={m} className="size-6 shrink-0 text-[10px]" />
          <span className="min-w-0 truncate font-medium">{m.nome}</span>
        </li>
      ))}
    </ul>
  )
}
