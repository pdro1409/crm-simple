import { KanbanSquare, MessageSquare, Settings, Users, type LucideIcon } from 'lucide-react'
import type { Papel } from '@/lib/tipos'
import { secoesDoPapel } from '@/features/config/secoes'

export type ItemNavegacao = { to: string; rotulo: string; icone: LucideIcon }

const ITENS: ItemNavegacao[] = [
  { to: '/mensagens', rotulo: 'Mensagens', icone: MessageSquare },
  { to: '/funil', rotulo: 'Funil', icone: KanbanSquare },
  { to: '/leads', rotulo: 'Leads', icone: Users },
  { to: '/configuracoes', rotulo: 'Configurações', icone: Settings },
]

/** Itens da barra principal. Configurações só aparece se o papel vê ao menos uma seção dela. */
export function itensPrincipais(papel: Papel): ItemNavegacao[] {
  return ITENS.filter((i) => i.to !== '/configuracoes' || secoesDoPapel(papel).length > 0)
}

/** Nome acessível do item, com o contador e o alerta (os marcadores visuais ficam ocultos do leitor de tela). */
export function rotuloItem(rotulo: string, naoLidas = 0, alerta = false): string {
  let r = rotulo
  if (naoLidas > 0) r += `, ${naoLidas} ${naoLidas === 1 ? 'conversa não lida' : 'conversas não lidas'}`
  if (alerta) r += ', alguma conexão não está conectada'
  return r
}
