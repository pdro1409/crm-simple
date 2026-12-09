import { useCallback, useRef, useState } from 'react'
import { useMidiaUrl } from './hooks-mensagens'

/**
 * URL assinada da mídia com renovação: se o elemento falha ao carregar (URL vencida),
 * pede uma URL nova uma vez; se a nova também falha, a mídia fica indisponível.
 */
export function useMidia(path: string) {
  const url = useMidiaUrl(path)
  const renovou = useRef(false)
  const [falhou, setFalhou] = useState(false)
  const { refetch } = url
  const aoErro = useCallback(() => {
    if (renovou.current) {
      setFalhou(true)
      return
    }
    renovou.current = true
    void refetch()
  }, [refetch])
  const aoCarregar = useCallback(() => {
    renovou.current = false
  }, [])
  return { url: url.data, carregando: url.isPending, indisponivel: falhou || !url.data, aoErro, aoCarregar }
}

