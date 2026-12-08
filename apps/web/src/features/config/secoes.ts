import { KanbanSquare, Smartphone, Tag, Users, type LucideIcon } from 'lucide-react'
import type { Papel } from '@/lib/tipos'

/** Endereço da seção Conexões (a antiga `/conexoes` redireciona para cá). */
export const CAMINHO_CONEXOES = '/configuracoes/conexoes'

export type SecaoConfig = {
  /** Segmento depois de `/configuracoes/`. */
  caminho: string
  rotulo: string
  icone: LucideIcon
  papeis: readonly Papel[]
}

/** Seções de Configurações, na ordem da coluna. Quem vê cada uma é o mesmo de antes (hoje, só admin). */
export const SECOES: readonly SecaoConfig[] = [
  { caminho: 'conexoes', rotulo: 'Conexões', icone: Smartphone, papeis: ['admin'] },
  { caminho: 'usuarios', rotulo: 'Usuários', icone: Users, papeis: ['admin'] },
  { caminho: 'funis', rotulo: 'Funis', icone: KanbanSquare, papeis: ['admin'] },
  { caminho: 'tags', rotulo: 'Tags', icone: Tag, papeis: ['admin'] },
]

export function secoesDoPapel(papel: Papel): SecaoConfig[] {
  return SECOES.filter((s) => s.papeis.includes(papel))
}
