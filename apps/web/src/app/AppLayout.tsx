import { NavLink, Outlet } from 'react-router'
import { KanbanSquare, LogOut, MessageSquare, Plug, Settings } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Dica } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { sair, useEuObrigatorio, useSessao } from '@/features/auth/sessao'

const ITENS = [
  { to: '/mensagens', rotulo: 'Mensagens', icone: MessageSquare, admin: false },
  { to: '/funil', rotulo: 'Funil', icone: KanbanSquare, admin: false },
  { to: '/conexoes', rotulo: 'Conexões', icone: Plug, admin: true },
  { to: '/configuracoes', rotulo: 'Configurações', icone: Settings, admin: true },
]

export function AppLayout() {
  const eu = useEuObrigatorio()
  const { sessao } = useSessao()
  const itens = ITENS.filter((i) => !i.admin || eu.papel === 'admin')

  return (
    <div className="flex h-full flex-col-reverse md:flex-row">
      <nav
        aria-label="Principal"
        className="flex shrink-0 items-center justify-around border-t border-zinc-800 bg-zinc-900 px-2 py-1 md:w-16 md:flex-col md:justify-start md:gap-1 md:border-r md:border-t-0 md:px-0 md:py-3"
      >
        <span className="mb-3 hidden size-9 items-center justify-center rounded-ui bg-primaria text-sm font-semibold text-sobre-primaria md:inline-flex" aria-hidden>
          C
        </span>
        {itens.map(({ to, rotulo, icone: Icone }) => (
          <Dica key={to} texto={rotulo}>
            <NavLink
              to={to}
              aria-label={rotulo}
              className={({ isActive }) =>
                cn(
                  'relative inline-flex size-10 items-center justify-center rounded-ui text-zinc-400 hover:bg-zinc-800 hover:text-white focus-visible:outline-white',
                  isActive &&
                    'bg-zinc-700 text-white before:absolute before:-left-3 before:top-2 before:bottom-2 before:hidden before:w-1 before:rounded-r before:bg-primaria md:before:block',
                )
              }
            >
              <Icone className="size-5" />
            </NavLink>
          </Dica>
        ))}
        <div className="md:mt-auto">
          <Menu>
            <MenuTrigger asChild>
              <button type="button" aria-label="Conta" className="inline-flex size-10 items-center justify-center rounded-full focus-visible:outline-white">
                <Avatar nome={eu.nome} className="size-8 bg-zinc-700 text-white" />
              </button>
            </MenuTrigger>
            <MenuContent side="right" align="end">
              <div className="px-2 py-1.5">
                <p className="truncate text-[13px] font-medium">{eu.nome}</p>
                <p className="truncate text-xs text-texto-3">{sessao?.user.email}</p>
              </div>
              <MenuSeparator />
              <MenuItem onSelect={() => void sair()}>
                <LogOut /> Sair
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </nav>
      <main className="min-h-0 min-w-0 flex-1">
        <Outlet />
      </main>
    </div>
  )
}
