import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useMapaMembros } from '../config/hooks'
import type { PermissaoConexao } from '../permissoes/perfis'
import { chaveTransferidaPorMim, type ConversaDetalhe } from './hooks-conversas'

export type Assumida = {
  /** Nome de quem assumiu (para a faixa), ou null se nada mudou, se fui eu ou se eu mesmo transferi. */
  nome: string | null
  /** Só bloqueia quando o usuário deixou de enxergar a conversa (sem admin, sem ver_todas e sem ser o responsável). */
  bloqueada: boolean
}

/**
 * Regra pura: a conversa foi assumida por outra pessoa enquanto estava aberta?
 * `inicial` é o responsável quando a conversa foi aberta; `atual`, o de agora.
 */
export function situacaoAssumida(p: {
  inicial: string | null
  atual: string | null
  euId: string
  admin: boolean
  verTodas: boolean
  transferidaPorMimPara: string | null | undefined
}): { assumida: boolean; bloqueada: boolean } {
  const { inicial, atual, euId } = p
  if (!atual || atual === inicial || atual === euId) return { assumida: false, bloqueada: false }
  if (p.transferidaPorMimPara === atual) return { assumida: false, bloqueada: false }
  return { assumida: true, bloqueada: !p.admin && !p.verTodas }
}

/** Nome de quem assumiu a conversa enquanto ela estava aberta e se o usuário deixou de poder responder. */
export function useAssumidaPorOutro(
  conversa: ConversaDetalhe,
  eu: { usuarioId: string; admin: boolean },
  permissoes: ReadonlyMap<string, Pick<PermissaoConexao, 'verTodas'>>,
): Assumida {
  const mapa = useMapaMembros()
  const [inicial] = useState(() => ({ id: conversa.id, responsavel: conversa.responsavel_id }))
  const { data: transferidaPorMimPara } = useQuery<string | null>({
    queryKey: chaveTransferidaPorMim(conversa.id),
    queryFn: () => null,
    enabled: false,
    staleTime: Infinity,
  })
  if (inicial.id !== conversa.id) return { nome: null, bloqueada: false }
  const s = situacaoAssumida({
    inicial: inicial.responsavel,
    atual: conversa.responsavel_id,
    euId: eu.usuarioId,
    admin: eu.admin,
    verTodas: permissoes.get(conversa.conexao_id)?.verTodas === true,
    transferidaPorMimPara,
  })
  if (!s.assumida || !conversa.responsavel_id) return { nome: null, bloqueada: false }
  return { nome: mapa.get(conversa.responsavel_id)?.nome ?? 'outra pessoa', bloqueada: s.bloqueada }
}
