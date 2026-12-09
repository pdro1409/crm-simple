import { useEffect, type ReactNode } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { Lock } from 'lucide-react'
import { toast } from 'sonner'
import { EstadoVazio } from '@/components/estado'
import { pode, type Chave } from '@/lib/permissoes'
import { useEuObrigatorio } from '@/features/auth/sessao'
import { primeiraTela } from './navegacao'

export const AVISO_SEM_PERMISSAO = 'Seu cargo não dá acesso a essa tela.'

/** Mostra a tela só se o cargo tem a chave; senão, leva para a primeira tela permitida com um aviso. */
export function ExigePermissao({ chave, children }: { chave: Chave; children: ReactNode }) {
  const eu = useEuObrigatorio()
  if (pode(eu, chave)) return children
  return <SemPermissao />
}

/** Sem permissão para a tela atual: vai para a primeira permitida (com aviso) ou mostra que não há nenhuma. */
export function SemPermissao() {
  const eu = useEuObrigatorio()
  const destino = primeiraTela(eu)
  if (!destino) return <NenhumaTela />
  return <RedirecionarComAviso para={destino} />
}

/** `/`: a primeira tela que o cargo libera. */
export function Inicio() {
  const eu = useEuObrigatorio()
  const destino = primeiraTela(eu)
  if (!destino) return <NenhumaTela />
  return <Navigate to={destino} replace />
}

export function RedirecionarComAviso({ para }: { para: string }) {
  const navegar = useNavigate()
  useEffect(() => {
    // `id` fixo: o aviso não se repete (StrictMode, ou duas guardas seguidas).
    toast.warning(AVISO_SEM_PERMISSAO, { id: 'sem-permissao' })
    void navegar(para, { replace: true })
  }, [navegar, para])
  return null
}

export function NenhumaTela() {
  return (
    <EstadoVazio
      className="h-full"
      icone={<Lock />}
      titulo="Seu cargo não dá acesso a nenhuma tela."
      texto="Fale com o administrador."
    />
  )
}
