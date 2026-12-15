import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { consultaStatusIa } from '../ia/hooks-ia'
import { consultaPerfil } from '../perfil/hooks'
import { consultaPermissoes } from '../permissoes/hooks'

/** `/mensagens/:conversaId`: a conversa aberta (o `Chat` lê permissões, perfil e status da IA). */
export function abreConversa(caminho: string): boolean {
  return /^\/mensagens\/[^/]+/.test(caminho)
}

/**
 * Adianta `/api/eu/permissoes`, `/api/eu/perfil` e `/api/ia` ao abrir uma conversa. Sem isso elas só saíam quando o
 * `Chat` montava: depois de `/api/eu` (a `RotaProtegida` espera por ele) e da conversa, em cascata. Assim saem junto
 * com `/api/eu`. Mesmas consultas e chaves dos hooks: com o cache em dia, nada é buscado de novo.
 */
export function useAdiantarConversa(ativo: boolean) {
  const qc = useQueryClient()
  useEffect(() => {
    if (!ativo) return
    void qc.prefetchQuery(consultaPermissoes)
    void qc.prefetchQuery(consultaPerfil)
    void qc.prefetchQuery(consultaStatusIa)
  }, [ativo, qc])
}
