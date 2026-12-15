import { useEffect, useRef } from 'react'
import { useAoMarcarMencoesLidas, useConversasComMencao } from '../notas/hooks'
import { useMarcarLida } from './hooks-conversas'

/**
 * Marca como lida ao abrir: com não lidas ou com menção não lida ao usuário (a API marca as duas).
 * Espera a contagem atual (`naoLidas` definido): marcar antes zeraria o número que o separador ainda vai ler.
 * Otimista: a lista, o contador e o sino zeram na hora (ver `useMarcarLida`). Se o POST falha, os caches voltam ao
 * valor real. Depois de uma falha a conversa fica bloqueada até chegar mensagem nova (`naoLidas` acima do valor que
 * falhou): a recarga da conversa e a do sino chegam em ordens diferentes e, com uma chave só, se alternariam em laço.
 */
export function useMarcarComoLida(conversaId: string, naoLidas: number | undefined) {
  const marcar = useMarcarLida()
  const mencionado = useConversasComMencao().has(conversaId)
  const mencoes = useAoMarcarMencoesLidas()
  const ultimo = useRef<string | null>(null)
  const falhou = useRef<{ conversaId: string; naoLidas: number } | null>(null)
  const { mutate } = marcar
  useEffect(() => {
    if (naoLidas === undefined) return
    if (naoLidas <= 0 && !mencionado) {
      ultimo.current = null
      return
    }
    const chave = `${conversaId}:${naoLidas}:${mencionado}`
    if (ultimo.current === chave) return
    const f = falhou.current
    if (f && f.conversaId === conversaId && naoLidas <= f.naoLidas) return
    ultimo.current = chave
    mencoes.otimista(conversaId)
    mutate(conversaId, {
      onSuccess: () => {
        falhou.current = null
      },
      onError: () => {
        falhou.current = { conversaId, naoLidas }
      },
      onSettled: () => mencoes.confirmar(),
    })
  }, [conversaId, naoLidas, mencionado, mutate, mencoes])
}

