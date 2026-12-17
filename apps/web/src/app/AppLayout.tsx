import { NavLink, Outlet, useMatch, useNavigate } from 'react-router'
import { Building2, LogOut, UserRound, WifiOff } from 'lucide-react'
import { Logo } from '@/components/logo'
import { AvatarMembro } from '@/components/avatar-membro'
import { Contador } from '@/components/ui/badge'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Dica } from '@/components/ui/tooltip'
import { horaCurta } from '@/lib/formato'
import { useOfflineHaMais } from '@/lib/online'
import { cn } from '@/lib/utils'
import { pode } from '@/lib/permissoes'
import { sair, useEuObrigatorio, useEuTempoReal, useNomeConta, useSessao, type Eu } from '@/features/auth/sessao'
import { useConexoes, useConexoesTempoReal } from '@/features/conexoes/hooks'
import { useMapaMembros } from '@/features/config/hooks'
import { CAMINHO_PERFIL } from '@/features/config/secoes'
import { useAlertaEsperaEncerrada, useAlertaNovasMensagens, useSomNovasMensagens } from '@/features/alertas/hooks'
import { useTituloNaoLidas } from '@/features/alertas/titulo'
import { useTotalNaoLidas } from '@/features/mensagens/hooks-nao-lidas'
import { useMencoesTempoReal } from '@/features/notas/hooks'
import { SinoMencoes } from '@/features/notas/Sino'
import { ItemMenuTema, SwitchTema } from '@/features/tema/SwitchTema'
import { itensPrincipais, rotuloItem, type ItemNavegacao } from './navegacao'

type Item = ItemNavegacao

export function AppLayout() {
  const eu = useEuObrigatorio()
  useEuTempoReal(eu)
  const itens = itensPrincipais(eu)
  const naoLidas = useTotalNaoLidas()
  const conexaoCaida = useAlgumaConexaoCaida(pode(eu, 'conexoes.gerenciar'))
  // No celular, a conversa aberta ocupa a tela inteira (como no WhatsApp).
  const emConversa = useMatch('/mensagens/:conversaId')
  useTituloNaoLidas(naoLidas)
  const [som] = useSomNovasMensagens(eu.usuarioId)
  useAlertaNovasMensagens({ ligado: som, conversaAberta: emConversa?.params.conversaId })
  useAlertaEsperaEncerrada({ ligado: som, conversaAberta: emConversa?.params.conversaId, usuarioId: eu.usuarioId })
  // Menções a quem vê Mensagens (a nota vive na conversa): sino, selo "@" da lista e plim.
  const veMensagens = pode(eu, 'mensagens.ver')
  useMencoesTempoReal({ usuarioId: eu.usuarioId, som, conversaAberta: emConversa?.params.conversaId, ativo: veMensagens })

  const marcador = (to: string) =>
    to === '/mensagens' ? { naoLidas } : to === '/configuracoes' ? { alerta: conexaoCaida } : {}

  return (
    <div className="flex h-full flex-col md:flex-row">
      <nav
        aria-label="Principal"
        className="hidden w-[84px] shrink-0 flex-col items-center border-r border-borda bg-superficie py-3 md:flex"
      >
        <NavLink to="/" aria-label="Atendy CRM, ir para o início" className="mb-4 rounded-ui">
          <Logo texto="nenhum" classeMonograma="size-9" />
        </NavLink>
        <ul className="flex w-full flex-col gap-1 px-2">
          {itens.map((item) => (
            <li key={item.to}>
              <ItemLateral item={item} {...marcador(item.to)} />
            </li>
          ))}
        </ul>
        <div className="mt-auto flex flex-col items-center gap-1">
          <Dica texto="Tema escuro">
            <SwitchTema className="mb-1" />
          </Dica>
          {veMensagens ? <SinoMencoes variante="lateral" /> : null}
          <MenuConta eu={eu} lado="right" />
        </div>
      </nav>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <FaixaOffline />
        <main className="min-h-0 min-w-0 flex-1">
          <Outlet />
        </main>
      </div>

      <nav
        aria-label="Principal"
        className={cn(
          'flex shrink-0 items-stretch justify-around border-t border-borda bg-superficie pb-[env(safe-area-inset-bottom)] md:hidden',
          emConversa && 'hidden',
        )}
      >
        {itens.map((item) => (
          <ItemInferior key={item.to} item={item} {...marcador(item.to)} />
        ))}
        {veMensagens ? <SinoMencoes variante="inferior" /> : null}
        <div className="flex min-w-11 flex-1 items-center justify-center">
          <MenuConta eu={eu} lado="top" />
        </div>
      </nav>
    </div>
  )
}

/** Quem gerencia Conexões: alguma conexão não está `conectado`. O ponto fica em Configurações. */
function useAlgumaConexaoCaida(ativo: boolean): boolean {
  const { data } = useConexoes()
  useConexoesTempoReal()
  return ativo && (data ?? []).some((c) => c.status !== 'conectado')
}

const ROTULO_CURTO: Record<string, string> = { Configurações: 'Config.', Automações: 'Automaç.' }

function Marcadores({ naoLidas = 0, alerta = false }: { naoLidas?: number; alerta?: boolean }) {
  return (
    <span aria-hidden>
      {naoLidas > 0 ? <Contador valor={naoLidas} className="absolute -right-2.5 -top-1.5 ring-2 ring-superficie" /> : null}
      {alerta ? <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-perigo ring-2 ring-superficie" /> : null}
    </span>
  )
}

function ItemLateral({ item, naoLidas, alerta }: { item: Item; naoLidas?: number; alerta?: boolean }) {
  const Icone = item.icone
  return (
    <NavLink
      to={item.to}
      aria-label={rotuloItem(item.rotulo, naoLidas, alerta)}
      className={({ isActive }) =>
        cn(
          'relative flex h-14 w-full flex-col items-center justify-center gap-1 rounded-ui text-[11px] font-medium text-texto-2 transition-colors hover:bg-hover hover:text-texto',
          isActive &&
            'bg-primaria-suave text-primaria-texto hover:bg-primaria-suave hover:text-primaria-texto before:absolute before:-left-2 before:top-2.5 before:bottom-2.5 before:w-[3px] before:rounded-r-full before:bg-primaria',
        )
      }
    >
      {({ isActive }) => (
        <>
          <span className="relative">
            <Icone className={cn('size-5', isActive ? 'text-primaria-traco' : undefined)} strokeWidth={isActive ? 2.25 : 2} aria-hidden />
            <Marcadores naoLidas={naoLidas} alerta={alerta} />
          </span>
          <span className="max-w-full truncate px-0.5">{ROTULO_CURTO[item.rotulo] ?? item.rotulo}</span>
        </>
      )}
    </NavLink>
  )
}

function ItemInferior({ item, naoLidas, alerta }: { item: Item; naoLidas?: number; alerta?: boolean }) {
  const Icone = item.icone
  return (
    <NavLink
      to={item.to}
      aria-label={rotuloItem(item.rotulo, naoLidas, alerta)}
      className={({ isActive }) =>
        cn(
          'relative flex min-h-14 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-texto-2',
          isActive && 'text-primaria-texto before:absolute before:inset-x-3 before:top-0 before:h-[3px] before:rounded-b-full before:bg-primaria',
        )
      }
    >
      {({ isActive }) => (
        <>
          <span className={cn('relative inline-flex h-7 w-12 items-center justify-center rounded-full', isActive && 'bg-primaria-suave')}>
            <Icone className={cn('size-5', isActive && 'text-primaria-traco')} aria-hidden />
            <Marcadores naoLidas={naoLidas} alerta={alerta} />
          </span>
          <span className="max-w-full truncate px-0.5">{ROTULO_CURTO[item.rotulo] ?? item.rotulo}</span>
        </>
      )}
    </NavLink>
  )
}

function MenuConta({
  eu,
  lado,
}: {
  eu: Eu
  lado: 'right' | 'top'
}) {
  const { sessao } = useSessao()
  const navegar = useNavigate()
  const conta = useNomeConta()
  const euMembro = useMapaMembros().get(eu.usuarioId) ?? { usuario_id: eu.usuarioId, nome: eu.nome, foto_path: null }
  return (
    <Menu>
      <Dica texto="Sua conta" lado={lado === 'right' ? 'right' : 'top'}>
        <MenuTrigger asChild>
          <button
            type="button"
            aria-label={`Conta de ${eu.nome}`}
            className="inline-flex size-11 items-center justify-center rounded-full hover:bg-hover"
          >
            <AvatarMembro membro={euMembro} className="size-8" />
          </button>
        </MenuTrigger>
      </Dica>
      <MenuContent side={lado} align="end" className="w-64">
        <MenuLabel className="flex items-center gap-2.5 py-2">
          <AvatarMembro membro={euMembro} className="size-9" />
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-semibold">{eu.nome}</span>
            <span className="block truncate text-xs font-normal text-texto-3">{sessao?.user.email}</span>
          </span>
        </MenuLabel>
        <MenuSeparator />
        <MenuLabel className="flex items-center gap-2 text-xs font-normal text-texto-2">
          <Building2 className="size-4 shrink-0 text-texto-3" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{conta.data ?? 'Empresa'}</span>
          <span className="max-w-28 shrink-0 truncate rounded-full bg-hover px-1.5 py-0.5 text-[11px] font-medium text-texto-2" title={eu.cargo.nome}>
            {eu.cargo.nome}
          </span>
        </MenuLabel>
        <MenuSeparator />
        <MenuItem onSelect={() => void navegar(CAMINHO_PERFIL)}>
          <UserRound /> Meu perfil
        </MenuItem>
        {/* No celular o switch do tema mora aqui; no desktop, no rodapé da barra lateral. */}
        {lado === 'top' ? <ItemMenuTema /> : null}
        <MenuSeparator />
        <MenuItem onSelect={() => void sair()}>
          <LogOut /> Sair
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

function FaixaOffline() {
  const { offline, desde } = useOfflineHaMais(5000)
  if (!offline) return null
  return (
    <div role="status" className="flex items-center gap-2 border-b border-aviso-borda bg-aviso-suave px-4 py-2 text-[13px] text-aviso-texto">
      <WifiOff className="size-4 shrink-0" aria-hidden />
      <span>
        Sem conexão com a internet{desde ? ` desde ${horaCurta(desde)}` : ''}. As mensagens serão atualizadas quando voltar.
      </span>
    </div>
  )
}
