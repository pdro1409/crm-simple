import type { ReactNode } from 'react'
import { AlarmClock, Smartphone, UserRound, Zap } from 'lucide-react'
import { AvatarMembro } from '@/components/avatar-membro'
import { horaCurta } from '@/lib/formato'
import type { Membro } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import type { AvatarAutor } from './autoria'

const ICONES = { automacao: Zap, fora_horario: AlarmClock, celular: Smartphone, ex: UserRound } as const
const TITULOS = { automacao: 'Automação', fora_horario: 'Fora do horário', celular: 'Pelo celular', ex: 'Ex-atendente' } as const

/** Foto redonda de 28 px do atendente no cabeçalho do grupo de bolhas enviadas, ou o ícone da origem. */
export function AvatarAutorBolha({ autor, membros }: { autor: AvatarAutor; membros: Map<string, Membro> }) {
  if (autor.tipo === 'membro') {
    const membro = membros.get(autor.usuarioId)
    return <AvatarMembro membro={membro} className="size-7 text-[11px]" />
  }
  const Icone = ICONES[autor.tipo]
  return (
    <span
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-borda bg-superficie-2 text-texto-2"
      title={TITULOS[autor.tipo]}
      data-testid="avatar-origem"
      data-autor={autor.tipo}
    >
      <Icone className="size-3.5" aria-hidden />
    </span>
  )
}

/**
 * Cabeçalho do grupo de bolhas (mesmo dia, lado e autor), acima da primeira: foto de 28 px, nome e hora
 * ("Lead Exemplo • 07:56"). Recebidas à esquerda, com o nome na cor estável do lead; enviadas à direita, com a foto
 * do atendente (ou o ícone da automação, do celular…) na ponta.
 */
export function CabecalhoGrupo({
  lado,
  foto,
  nome,
  cor,
  data,
  mensagemId,
}: {
  lado: 'entrada' | 'saida'
  foto: ReactNode
  /** Sem nome (membros ainda carregando): só a hora. */
  nome: string | null
  /** Cor do nome (já com contraste AA sobre o branco); sem ela, `texto`. */
  cor?: string
  /** `criado_em` da primeira bolha do grupo. */
  data: string
  /** Primeira mensagem do grupo (para testes e para achar o cabeçalho a partir da bolha). */
  mensagemId: string
}) {
  const saida = lado === 'saida'
  return (
    <div
      className={cn('mt-3 flex min-w-0 items-center gap-2', saida && 'flex-row-reverse')}
      data-testid="cabecalho-grupo"
      data-grupo-de={mensagemId}
    >
      {foto ? <span className="flex size-7 shrink-0">{foto}</span> : null}
      <span className={cn('flex min-w-0 items-baseline gap-1 text-[13px] leading-5', saida && 'justify-end')}>
        {nome ? (
          <>
            <span className="min-w-0 truncate font-semibold text-texto" style={cor ? { color: cor } : undefined} data-testid="nome-grupo">
              {nome}
            </span>
            <span aria-hidden className="text-chat-texto-2">
              •
            </span>
          </>
        ) : null}
        <time dateTime={data} className="shrink-0 text-xs tabular-nums text-chat-texto-2">
          {horaCurta(data)}
        </time>
      </span>
    </div>
  )
}
