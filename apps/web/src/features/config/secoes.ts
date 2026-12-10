import { Building2, CalendarClock, IdCard, KanbanSquare, Package, Smartphone, Tag, UserRound, Users, type LucideIcon } from 'lucide-react'
import { pode, type Chave, type ComPermissoes } from '@/lib/permissoes'

/** Endereço da seção Conexões (a antiga `/conexoes` redireciona para cá). */
export const CAMINHO_CONEXOES = '/configuracoes/conexoes'

export const CAMINHO_PERFIL = '/configuracoes/perfil'

export type SecaoConfig = {
  /** Segmento depois de `/configuracoes/`. */
  caminho: string
  rotulo: string
  icone: LucideIcon
  /**
   * Chave que libera a seção; `acessoTotal` = só o Administrador (Usuários, Cargos e Empresa);
   * `todos` = qualquer membro (Meu perfil).
   */
  exige: Chave | 'acessoTotal' | 'todos'
}

/** Seções de Configurações, na ordem da coluna. */
export const SECOES: readonly SecaoConfig[] = [
  { caminho: 'perfil', rotulo: 'Meu perfil', icone: UserRound, exige: 'todos' },
  { caminho: 'conexoes', rotulo: 'Conexões', icone: Smartphone, exige: 'conexoes.gerenciar' },
  { caminho: 'usuarios', rotulo: 'Usuários', icone: Users, exige: 'acessoTotal' },
  { caminho: 'cargos', rotulo: 'Cargos', icone: IdCard, exige: 'acessoTotal' },
  { caminho: 'funis', rotulo: 'Funis', icone: KanbanSquare, exige: 'funis.gerenciar' },
  { caminho: 'tags', rotulo: 'Tags', icone: Tag, exige: 'tags.gerenciar' },
  { caminho: 'produtos', rotulo: 'Produtos', icone: Package, exige: 'produtos.gerenciar' },
  { caminho: 'horario', rotulo: 'Horário comercial', icone: CalendarClock, exige: 'automacoes.editar' },
  { caminho: 'empresa', rotulo: 'Empresa', icone: Building2, exige: 'acessoTotal' },
]

export function podeSecao(eu: ComPermissoes, secao: SecaoConfig): boolean {
  if (secao.exige === 'todos') return true
  return secao.exige === 'acessoTotal' ? eu.cargo.acessoTotal : pode(eu, secao.exige)
}

export function secoesPermitidas(eu: ComPermissoes): SecaoConfig[] {
  return SECOES.filter((s) => podeSecao(eu, s))
}

/** Seções que o cargo libera, sem as de todo membro (Meu perfil). */
export function secoesDoCargo(eu: ComPermissoes): SecaoConfig[] {
  return SECOES.filter((s) => s.exige !== 'todos' && podeSecao(eu, s))
}

/**
 * Seção que `/configuracoes` abre no desktop: a primeira que o cargo libera (Conexões, para o admin), mesmo
 * com "Meu perfil" no topo da coluna; sem nenhuma, "Meu perfil".
 */
export function secaoInicial(eu: ComPermissoes): SecaoConfig | undefined {
  return secoesDoCargo(eu)[0] ?? secoesPermitidas(eu)[0]
}
