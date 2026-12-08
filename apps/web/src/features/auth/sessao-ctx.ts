import { createContext } from 'react'
import type { Session } from '@supabase/supabase-js'

export type Sessao = {
  sessao: Session | null
  carregandoSessao: boolean
  /** A sessão caiu sem o usuário pedir para sair (token venceu ou foi revogado). */
  expirou: boolean
  limparExpirou: () => void
}

export const SessaoCtx = createContext<Sessao>({
  sessao: null,
  carregandoSessao: true,
  expirou: false,
  limparExpirou: () => {},
})
