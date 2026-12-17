import { Link, Navigate, NavLink, Outlet, useMatch } from 'react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMidiaQuery } from '@/lib/midia-query'
import { cn } from '@/lib/utils'
import { SemPermissao, RedirecionarComAviso } from '@/app/guardas'
import { rotuloItem } from '@/app/navegacao'
import { useEuObrigatorio } from '../auth/sessao'
import { useConexoes } from '../conexoes/hooks'
import { SECOES, secaoInicial, secoesPermitidas, type SecaoConfig } from './secoes'

export { UsuariosPagina } from './UsuariosPagina'
export { TagsPagina } from './TagsPagina'
export { ProdutosPagina } from './ProdutosPagina'
export { FunisPagina } from './FunisPagina'
export { CargosPagina } from '../cargos/CargosPagina'
export { HorarioPagina } from './HorarioPagina'

/**
 * Configurações: coluna de seções à esquerda e a seção à direita.
 * No celular, `/configuracoes` mostra só a lista; a seção abre na tela inteira com "voltar".
 */
export function ConfigLayout() {
  const eu = useEuObrigatorio()
  const secoes = secoesPermitidas(eu)
  const casou = useMatch('/configuracoes/:secao/*')
  const atual = casou?.params.secao ?? null

  if (secoes.length === 0) return <SemPermissao />
  if (atual && !secoes.some((s) => s.caminho === atual)) {
    // Seção que existe mas o cargo não libera: avisa. Endereço desconhecido: só volta.
    return SECOES.some((s) => s.caminho === atual) ? (
      <RedirecionarComAviso para="/configuracoes" />
    ) : (
      <Navigate to="/configuracoes" replace />
    )
  }

  return (
    <div className="flex h-full min-h-0">
      <nav
        aria-label="Configurações"
        className={cn(
          'w-full shrink-0 flex-col overflow-y-auto border-borda bg-superficie md:flex md:w-[232px] md:border-r',
          atual ? 'hidden' : 'flex',
        )}
      >
        <h1 className="px-5 pb-2 pt-4 text-lg font-semibold leading-7 tracking-tight md:px-4">Configurações</h1>
        <ul className="flex flex-col gap-0.5 px-2 pb-4 max-md:divide-y max-md:divide-borda max-md:px-0">
          {secoes.map((s) => (
            <li key={s.caminho}>
              <ItemSecao secao={s} alerta={s.caminho === 'conexoes'} />
            </li>
          ))}
        </ul>
      </nav>

      <div className={cn('min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-fundo md:flex', atual ? 'flex' : 'hidden')}>
        <div className="border-b border-borda bg-superficie px-2 py-1.5 md:hidden">
          <Button asChild variant="fantasma" tamanho="sm">
            <Link to="/configuracoes">
              <ChevronLeft /> Configurações
            </Link>
          </Button>
        </div>
        <div className="px-4 py-5 sm:px-6 sm:py-6">
          <div className="mx-auto w-full max-w-[880px] @container">
            <Outlet />
          </div>
        </div>
      </div>
    </div>
  )
}

/** `/configuracoes` sem seção: no desktop vai para a primeira permitida; no celular, a lista basta. */
export function ConfigIndice() {
  const eu = useEuObrigatorio()
  const desktop = useMidiaQuery('(min-width: 768px)')
  const inicial = secaoInicial(eu)
  if (!desktop || !inicial) return null
  return <Navigate to={inicial.caminho} replace />
}

function ItemSecao({ secao, alerta }: { secao: SecaoConfig; alerta: boolean }) {
  const Icone = secao.icone
  const caida = useConexaoCaida(alerta)
  return (
    <NavLink
      to={`/configuracoes/${secao.caminho}`}
      aria-label={rotuloItem(secao.rotulo, 0, caida)}
      className={({ isActive }) =>
        cn(
          'flex h-12 items-center gap-3 px-5 text-sm font-medium text-texto transition-colors hover:bg-hover',
          'md:h-9 md:gap-2.5 md:rounded-ui md:px-2.5 md:text-[13px] md:text-texto-2 md:hover:text-texto pointer-coarse:md:h-11',
          isActive && 'md:bg-primaria-suave md:text-primaria-texto md:hover:bg-primaria-suave md:hover:text-primaria-texto',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icone className={cn('size-4 shrink-0 text-texto-2', isActive && 'md:text-primaria-traco')} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{secao.rotulo}</span>
          {caida ? <span aria-hidden className="size-2 shrink-0 rounded-full bg-perigo" /> : null}
          <ChevronRight className="size-4 shrink-0 text-texto-3 md:hidden" aria-hidden />
        </>
      )}
    </NavLink>
  )
}

/** Alguma conexão fora de `conectado` (a lista já é assinada pelo AppLayout). */
function useConexaoCaida(ativo: boolean): boolean {
  const { data } = useConexoes()
  return ativo && (data ?? []).some((c) => c.status !== 'conectado')
}
