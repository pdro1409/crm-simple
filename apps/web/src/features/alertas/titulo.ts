import { useEffect } from 'react'

export const TITULO_APP = 'Atendy CRM'

/** "(3) Atendy CRM" com não lidas; "Atendy CRM" com zero. */
export function tituloComNaoLidas(total: number): string {
  return total > 0 ? `(${total}) ${TITULO_APP}` : TITULO_APP
}

/** Mantém o título da aba com o total de conversas não lidas (o mesmo número do badge de Mensagens). */
export function useTituloNaoLidas(total: number) {
  useEffect(() => {
    document.title = tituloComNaoLidas(total)
  }, [total])
  useEffect(
    () => () => {
      document.title = TITULO_APP
    },
    [],
  )
}
