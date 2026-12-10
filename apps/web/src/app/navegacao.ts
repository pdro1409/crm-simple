import { KanbanSquare, LayoutDashboard, MessageSquare, Settings, Users, Workflow, type LucideIcon } from 'lucide-react'
import { pode, type Chave, type ComPermissoes } from '@/lib/permissoes'
import { secoesDoCargo, secoesPermitidas } from '@/features/config/secoes'

export type ItemNavegacao = { to: string; rotulo: string; icone: LucideIcon }

/** `chave: null` = Configurações, que aparece se alguma seção dela é permitida ("Meu perfil" é de todos). */
const ITENS: (ItemNavegacao & { chave: Chave | null })[] = [
  // Primeiro: quem tem `dashboard.ver` (o Administrador, por acesso total) começa no Dashboard.
  { to: '/dashboard', rotulo: 'Dashboard', icone: LayoutDashboard, chave: 'dashboard.ver' },
  { to: '/mensagens', rotulo: 'Mensagens', icone: MessageSquare, chave: 'mensagens.ver' },
  { to: '/funil', rotulo: 'Funil', icone: KanbanSquare, chave: 'funil.ver' },
  { to: '/leads', rotulo: 'Leads', icone: Users, chave: 'leads.ver' },
  { to: '/automacoes', rotulo: 'Automações', icone: Workflow, chave: 'automacoes.ver' },
  { to: '/configuracoes', rotulo: 'Configurações', icone: Settings, chave: null },
]

/** Itens da barra principal que o cargo libera. */
export function itensPrincipais(eu: ComPermissoes): ItemNavegacao[] {
  return ITENS.filter((i) => (i.chave ? pode(eu, i.chave) : secoesPermitidas(eu).length > 0)).map(
    ({ to, rotulo, icone }) => ({ to, rotulo, icone }),
  )
}

/**
 * Primeira tela que o cargo libera (`null` = nenhuma). "Meu perfil" (todo membro) não conta: sem nenhuma
 * tela do cargo, o app mostra o estado "seu cargo não dá acesso a nenhuma tela".
 */
export function primeiraTela(eu: ComPermissoes): string | null {
  const item = ITENS.find((i) => (i.chave ? pode(eu, i.chave) : secoesDoCargo(eu).length > 0))
  return item?.to ?? null
}

/** Nome acessível do item, com o contador e o alerta (os marcadores visuais ficam ocultos do leitor de tela). */
export function rotuloItem(rotulo: string, naoLidas = 0, alerta = false): string {
  let r = rotulo
  if (naoLidas > 0) r += `, ${naoLidas} ${naoLidas === 1 ? 'conversa não lida' : 'conversas não lidas'}`
  if (alerta) r += ', alguma conexão não está conectada'
  return r
}
