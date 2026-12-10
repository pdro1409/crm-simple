/** Dica do mini-avatar da lista: o responsável da conversa e, quando é outra pessoa, o atendente principal do lead. */
export function dicaResponsavel(responsavel: string, principal: string | null): string {
  return principal ? `Responsável: ${responsavel} · Atendente principal: ${principal}` : `Responsável: ${responsavel}`
}
