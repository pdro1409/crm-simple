import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { useRealtime } from '@/lib/realtime'
import { criarLimitador, deveTocarSom, lerSomLigado, salvarSomLigado, type MensagemNova } from './regra-som'
import { prepararSom, tocarPlim } from './som'

const ouvintesSom = new Set<() => void>()
function assinarSom(f: () => void) {
  ouvintesSom.add(f)
  return () => {
    ouvintesSom.delete(f)
  }
}

/** Preferência "Som de novas mensagens" do usuário (ligada por padrão, salva no navegador, igual em toda a tela). */
export function useSomNovasMensagens(usuarioId: string): [boolean, (v: boolean) => void] {
  const ligado = useSyncExternalStore(
    assinarSom,
    () => lerSomLigado(usuarioId),
    () => true,
  )
  const mudar = useCallback(
    (v: boolean) => {
      salvarSomLigado(usuarioId, v)
      ouvintesSom.forEach((f) => f())
    },
    [usuarioId],
  )
  return [ligado, mudar]
}

/**
 * Toca o plim quando chega mensagem do lead numa conversa visível (o Realtime respeita a RLS) e a aba
 * está oculta ou a conversa não é a aberta. No máximo um som a cada 3 s.
 */
export function useAlertaNovasMensagens({
  ligado,
  conversaAberta,
  tocar = tocarPlim,
}: {
  ligado: boolean
  conversaAberta: string | null | undefined
  tocar?: () => boolean | void
}) {
  const limitador = useRef<(() => boolean) | null>(null)
  useEffect(() => prepararSom(), [])

  useRealtime(
    'mensagens',
    (p) => {
      if (p.eventType !== 'INSERT') return
      const pode = deveTocarSom({
        mensagem: p.new as MensagemNova,
        conversaAberta,
        abaOculta: typeof document !== 'undefined' && document.hidden,
        ligado,
      })
      if (!pode) return
      limitador.current ??= criarLimitador()
      if (limitador.current()) tocar()
    },
    { eventos: ['INSERT'], ativo: ligado },
  )
}
