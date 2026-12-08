import { useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { SessaoCtx } from './sessao-ctx'

export function SessaoProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [carregandoSessao, setCarregando] = useState(true)
  const qc = useQueryClient()

  useEffect(() => {
    let vivo = true
    void supabase.auth.getSession().then(({ data }) => {
      if (!vivo) return
      setSessao(data.session)
      setCarregando(false)
    })
    const { data } = supabase.auth.onAuthStateChange((evento, nova) => {
      setSessao(nova)
      setCarregando(false)
      if (evento === 'SIGNED_OUT') qc.clear()
    })
    return () => {
      vivo = false
      data.subscription.unsubscribe()
    }
  }, [qc])

  return <SessaoCtx.Provider value={{ sessao, carregandoSessao }}>{children}</SessaoCtx.Provider>
}

