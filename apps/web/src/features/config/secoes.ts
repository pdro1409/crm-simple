import { Building2, KanbanSquare, Smartphone, Tag, UserRound, Users, type LucideIcon } from 'lucide-react'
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

export const CAMINHO_PERFIL = '/configuracoes/perfil'

/** Seções de Configurações, na ordem da coluna. "Meu perfil" vale para todos; o resto, só admin. */
export const SECOES: readonly SecaoConfig[] = [
  { caminho: 'perfil', rotulo: 'Meu perfil', icone: UserRound, papeis: ['admin', 'atendente'] },
  { caminho: 'conexoes', rotulo: 'Conexões', icone: Smartphone, papeis: ['admin'] },
  { caminho: 'usuarios', rotulo: 'Usuários', icone: Users, papeis: ['admin'] },
  { caminho: 'funis', rotulo: 'Funis', icone: KanbanSquare, papeis: ['admin'] },
  { caminho: 'tags', rotulo: 'Tags', icone: Tag, papeis: ['admin'] },
  { caminho: 'empresa', rotulo: 'Empresa', icone: Building2, papeis: ['admin'] },
]

export function secoesDoPapel(papel: Papel): SecaoConfig[] {
  return SECOES.filter((s) => s.papeis.includes(papel))
}

/**
 * Seção que `/configuracoes` abre no desktop. Admin cai em Conexões (o que ele mais usa ali), mesmo
 * com "Meu perfil" no topo da coluna; o atendente só tem "Meu perfil".
 */
export function secaoInicial(papel: Papel): SecaoConfig | undefined {
  const secoes = secoesDoPapel(papel)
  return secoes.find((s) => s.caminho === 'conexoes') ?? secoes[0]
}
