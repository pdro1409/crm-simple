import type { Conversa } from '@/lib/tipos'

type Situacao = Conversa['situacao']
export type SituacaoConversa = Situacao

/** Dica onde o atendente não troca: conversa finalizada ou arquivada (a API responde 409 situacao_invalida). */
export const DICA_REABRIR_ATENDENTE = 'Reabra a conversa para trocar o atendente'

/** Aberta ou em espera: a conversa troca de atendente. Sem situação (dado antigo/teste), vale como aberta. */
export function trocaAtendente(situacao: Situacao | null | undefined): boolean {
  return !situacao || situacao === 'aberta' || situacao === 'em_espera'
}

/**
 * Conversa onde o "Atendente ▸" do funil e de Leads age: a mais recente entre as abertas ou em espera (a mesma
 * escolha de `POST /leads/:id/atendente`). `null` se todas estão finalizadas ou arquivadas.
 */
export function conversaParaAtendente<C extends { situacao?: Situacao | null; ultima_mensagem_em: string | null }>(
  conversas: readonly C[],
): C | null {
  let melhor: C | null = null
  for (const c of conversas) {
    if (!trocaAtendente(c.situacao)) continue
    if (!melhor || (c.ultima_mensagem_em ?? '') > (melhor.ultima_mensagem_em ?? '')) melhor = c
  }
  return melhor
}

export type ItemMenu = 'espera' | 'finalizar' | 'arquivar'

/** Itens do `⋮` por situação (docs/plano-fechar-conversas.md, "Cabeçalho do chat"). */
export const MENU_POR_SITUACAO: Record<Situacao, readonly ItemMenu[]> = {
  aberta: ['espera', 'arquivar'],
  em_espera: ['finalizar', 'espera', 'arquivar'],
  finalizada: ['arquivar'],
  arquivada: [],
}
