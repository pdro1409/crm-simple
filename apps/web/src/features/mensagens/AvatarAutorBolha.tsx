import { AlarmClock, Smartphone, UserRound, Zap } from 'lucide-react'
import { AvatarMembro } from '@/components/avatar-membro'
import type { Membro } from '@/lib/tipos'
import type { AvatarAutor } from './autoria'

const ICONES = { automacao: Zap, fora_horario: AlarmClock, celular: Smartphone, ex: UserRound } as const
const TITULOS = { automacao: 'Automação', fora_horario: 'Fora do horário', celular: 'Pelo celular', ex: 'Ex-atendente' } as const

/** Foto redonda de 28 px do atendente ao lado da última bolha enviada do bloco, ou o ícone da origem. */
export function AvatarAutorBolha({ autor, membros }: { autor: AvatarAutor; membros: Map<string, Membro> }) {
  if (autor.tipo === 'membro') {
    const membro = membros.get(autor.usuarioId)
    return <AvatarMembro membro={membro} className="size-7 text-[11px]" />
  }
  const Icone = ICONES[autor.tipo]
  return (
    <span
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-chat-pilula text-texto-2 shadow-bolha"
      title={TITULOS[autor.tipo]}
      data-testid="avatar-origem"
      data-autor={autor.tipo}
    >
      <Icone className="size-3.5" aria-hidden />
    </span>
  )
}
