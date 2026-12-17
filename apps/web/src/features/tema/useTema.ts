import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useSessao } from '@/features/auth/sessao'
import {
  aplicarTema,
  assinarPreferencia,
  assinarSistema,
  espelharUltimo,
  lerPreferencia,
  salvarPreferencia,
  sistemaEscuro,
  temaEfetivo,
  type Preferencia,
  type TemaEfetivo,
} from './tema'

export type Tema = {
  /** O que a pessoa escolheu; `sistema` enquanto não escolheu. */
  preferencia: Preferencia
  /** O tema que está valendo agora. */
  efetivo: TemaEfetivo
  /** Troca claro ↔ escuro e grava a escolha. */
  alternar: () => void
  /** Apaga a escolha: volta a seguir o sistema. */
  usarSistema: () => void
}

/** Tema de um usuário (sem usuário, a última escolha deste navegador). */
export function useTemaDoUsuario(usuarioId: string | null | undefined): Tema {
  const preferencia = useSyncExternalStore(
    assinarPreferencia,
    () => lerPreferencia(usuarioId),
    () => 'sistema' as const,
  )
  const escuroNoSistema = useSyncExternalStore(assinarSistema, sistemaEscuro, () => false)
  const efetivo = temaEfetivo(preferencia, escuroNoSistema)

  const alternar = useCallback(() => {
    const novo: TemaEfetivo = efetivo === 'escuro' ? 'claro' : 'escuro'
    aplicarTema(novo, { animar: true })
    salvarPreferencia(usuarioId, novo)
  }, [efetivo, usuarioId])

  const usarSistema = useCallback(() => {
    aplicarTema(temaEfetivo('sistema', sistemaEscuro()), { animar: true })
    salvarPreferencia(usuarioId, 'sistema')
  }, [usuarioId])

  return { preferencia, efetivo, alternar, usarSistema }
}

/** Tema do usuário logado. */
export function useTema(): Tema {
  const { sessao } = useSessao()
  return useTemaDoUsuario(sessao?.user.id)
}

/**
 * Mantém o `<html>` no tema efetivo (troca de usuário, mudança do sistema, outra aba) e espelha a escolha
 * do usuário logado em `atendy:tema:ultimo`. Montado uma vez, no topo do app.
 */
export function useAplicarTema(): TemaEfetivo {
  const { sessao } = useSessao()
  const usuarioId = sessao?.user.id
  const { preferencia, efetivo } = useTemaDoUsuario(usuarioId)
  useEffect(() => {
    aplicarTema(efetivo)
  }, [efetivo])
  useEffect(() => {
    if (usuarioId) espelharUltimo(preferencia)
  }, [usuarioId, preferencia])
  return efetivo
}
