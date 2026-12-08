import { Navigate, Outlet, useLocation } from 'react-router'
import { EstadoErro } from '@/components/estado'
import { Spinner } from '@/components/ui/spinner'
import { useEu, useSessao } from './sessao'

function TelaCarregando() {
  return (
    <div className="flex h-full items-center justify-center">
      <Spinner className="size-6" />
    </div>
  )
}

/** Exige sessão e conta. Sem sessão → /entrar. Sem conta → /criar-conta. */
export function RotaProtegida() {
  const { sessao, carregandoSessao } = useSessao()
  const eu = useEu()
  const local = useLocation()

  if (carregandoSessao) return <TelaCarregando />
  if (!sessao) return <Navigate to="/entrar" replace state={{ de: local.pathname }} />
  if (eu.isPending) return <TelaCarregando />
  if (eu.isError) return <EstadoErro className="h-full" aoTentar={() => void eu.refetch()} />
  if (eu.data === null) return <Navigate to="/criar-conta" replace />
  return <Outlet />
}

export function RotaAdmin() {
  const eu = useEu()
  if (eu.data?.papel !== 'admin') return <Navigate to="/mensagens" replace />
  return <Outlet />
}

/** Páginas de entrada: quem já tem conta vai direto para o app. */
export function RotaPublica() {
  const { sessao, carregandoSessao } = useSessao()
  const eu = useEu()
  const local = useLocation()
  if (carregandoSessao) return <TelaCarregando />
  if (sessao && eu.isPending) return <TelaCarregando />
  if (sessao && eu.data) return <Navigate to="/mensagens" replace />
  if (sessao && eu.data === null && local.pathname !== '/criar-conta') return <Navigate to="/criar-conta" replace />
  return <Outlet />
}
