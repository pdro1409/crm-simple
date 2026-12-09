import { useFotoMembro } from '@/lib/fotos-leads'
import { Avatar } from './ui/avatar'

/**
 * Atendente: foto do bucket `avatares` (URL assinada) ou as iniciais coloridas pelo id. Sem membro (ex-atendente
 * removido da conta), avatar neutro com as iniciais do nome que sobrou, ou vazio.
 */
export function AvatarMembro({
  membro,
  className,
  titulo,
}: {
  /** `usuario_id`, `nome` e `foto_path` da linha de `membros` (ou null quando o autor saiu da conta). */
  membro: { usuario_id: string; nome: string; foto_path: string | null } | null | undefined
  className?: string
  /** Rótulo acessível; sem ele o avatar é decorativo. */
  titulo?: string
}) {
  const src = useFotoMembro(membro?.foto_path)
  return (
    <Avatar
      nome={membro?.nome ?? null}
      semente={membro?.usuario_id}
      neutro={!membro}
      src={src}
      className={className}
      titulo={titulo}
    />
  )
}
