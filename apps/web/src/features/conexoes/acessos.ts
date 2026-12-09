import type { Membro } from '@/lib/tipos'

/**
 * Separa os membros para "Usuários com acesso": quem tem cargo com acesso total vê todos os números
 * (aparece travado); os demais escolhem-se por número.
 */
export function separarPorAcesso<M extends Pick<Membro, 'cargo_id'>>(
  membros: readonly M[],
  cargos: ReadonlyMap<string, { acessoTotal: boolean }>,
): { acessoTotal: M[]; porNumero: M[] } {
  const acessoTotal: M[] = []
  const porNumero: M[] = []
  for (const m of membros) (cargos.get(m.cargo_id)?.acessoTotal ? acessoTotal : porNumero).push(m)
  return { acessoTotal, porNumero }
}
