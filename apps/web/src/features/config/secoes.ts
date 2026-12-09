import { CalendarClock, IdCard, KanbanSquare, Smartphone, Tag, Users, type LucideIcon } from 'lucide-react'
import { pode, type Chave, type ComPermissoes } from '@/lib/permissoes'

/** Endereço da seção Conexões (a antiga `/conexoes` redireciona para cá). */
export const CAMINHO_CONEXOES = '/configuracoes/conexoes'

export type SecaoConfig = {
  /** Segmento depois de `/configuracoes/`. */
  caminho: string
  rotulo: string
  icone: LucideIcon
  /** Chave que libera a seção; `acessoTotal` = só o Administrador (Usuários e Cargos). */
  exige: Chave | 'acessoTotal'
}

/** Seções de Configurações, na ordem da coluna. */
export const SECOES: readonly SecaoConfig[] = [
  { caminho: 'conexoes', rotulo: 'Conexões', icone: Smartphone, exige: 'conexoes.gerenciar' },
  { caminho: 'usuarios', rotulo: 'Usuários', icone: Users, exige: 'acessoTotal' },
  { caminho: 'cargos', rotulo: 'Cargos', icone: IdCard, exige: 'acessoTotal' },
  { caminho: 'funis', rotulo: 'Funis', icone: KanbanSquare, exige: 'funis.gerenciar' },
  { caminho: 'tags', rotulo: 'Tags', icone: Tag, exige: 'tags.gerenciar' },
  { caminho: 'horario', rotulo: 'Horário comercial', icone: CalendarClock, exige: 'automacoes.editar' },
]

export function podeSecao(eu: ComPermissoes, secao: SecaoConfig): boolean {
  return secao.exige === 'acessoTotal' ? eu.cargo.acessoTotal : pode(eu, secao.exige)
}

export function secoesPermitidas(eu: ComPermissoes): SecaoConfig[] {
  return SECOES.filter((s) => podeSecao(eu, s))
}
