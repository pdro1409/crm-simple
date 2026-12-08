import { createContext } from 'react'
import type { Session } from '@supabase/supabase-js'

export type Sessao = {
  sessao: Session | null
  carregandoSessao: boolean
}

export const SessaoCtx = createContext<Sessao>({ sessao: null, carregandoSessao: true })

