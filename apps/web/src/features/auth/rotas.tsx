import { Navigate, Outlet, useLocation } from 'react-router'
import { EstadoErro } from '@/components/estado'
import { Monograma } from '@/components/logo'
import { Spinner } from '@/components/ui/spinner'
import { abreConversa, useAdiantarConversa } from '../mensagens/adiantar'
import { SemAcessoPagina } from './paginas'
import { useEu, useSessao } from './sessao'

function TelaCarregando() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-fundo">
      <Monograma className="size-10" />
      <Spinner className="size-5" rotulo="Carregando" />
    </div>
  )
}

/** Exige sessão e conta. Sem sessão → /entrar (volta para cá depois). Sem conta → aviso de acesso pendente. */
export function RotaProtegida() {
  const { sessao, carregandoSessao } = useSessao()
  const eu = useEu()
  const local = useLocation()
  // Com a conversa aberta, as consultas do Chat saem junto com /api/eu (sem esperar por ele).
  useAdiantarConversa(Boolean(sessao) && abreConversa(local.pathname))

  if (carregandoSessao) return <TelaCarregando />
  if (!sessao) return <Navigate to="/entrar" replace state={{ de: `${local.pathname}${local.search}` }} />
  if (eu.isPending) return <TelaCarregando />
  if (eu.isError) return <EstadoErro className="h-full" aoTentar={() => void eu.refetch()} />
  if (eu.data === null) return <SemAcessoPagina />
  return <Outlet />
}

/** Páginas de entrada: quem já tem conta vai direto para o app (ou para onde estava). */
export function RotaPublica() {
  const { sessao, carregandoSessao } = useSessao()
  const eu = useEu()
  const local = useLocation()
  const de = (local.state as { de?: string } | null)?.de
  if (carregandoSessao) return <TelaCarregando />
  if (sessao && eu.isPending) return <TelaCarregando />
  if (sessao && eu.data) return <Navigate to={de && de !== '/entrar' ? de : '/'} replace />
  if (sessao && eu.data === null) return <SemAcessoPagina />
  return <Outlet />
}
