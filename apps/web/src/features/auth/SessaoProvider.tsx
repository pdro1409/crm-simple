import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { marcarEventoRecuperacao } from '@/lib/link-auth'
import { supabase } from '@/lib/supabase'
import { saidaFoiPedida } from './sessao'
import { SessaoCtx } from './sessao-ctx'

export function SessaoProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null)
  const [carregandoSessao, setCarregando] = useState(true)
  const [expirou, setExpirou] = useState(false)
  const tinhaSessao = useRef(false)
  const qc = useQueryClient()

  useEffect(() => {
    let vivo = true
    void supabase.auth.getSession().then(({ data }) => {
      if (!vivo) return
      tinhaSessao.current = Boolean(data.session)
      setSessao(data.session)
      setCarregando(false)
    })
    const { data } = supabase.auth.onAuthStateChange((evento, nova) => {
      if (evento === 'PASSWORD_RECOVERY') marcarEventoRecuperacao()
      if (evento === 'SIGNED_OUT') {
        if (tinhaSessao.current && !saidaFoiPedida()) setExpirou(true)
        qc.clear()
      }
      // Troca de e-mail confirmada (ou pedida) em outra aba: o perfil relê o usuário do Auth.
      if (evento === 'USER_UPDATED') void qc.invalidateQueries({ queryKey: ['auth-usuario'] })
      if (nova) setExpirou(false)
      tinhaSessao.current = Boolean(nova)
      setSessao(nova)
      setCarregando(false)
    })
    return () => {
      vivo = false
      data.subscription.unsubscribe()
    }
  }, [qc])

  const limparExpirou = useCallback(() => setExpirou(false), [])
  const valor = useMemo(
    () => ({ sessao, carregandoSessao, expirou, limparExpirou }),
    [sessao, carregandoSessao, expirou, limparExpirou],
  )
  return <SessaoCtx.Provider value={valor}>{children}</SessaoCtx.Provider>
}
