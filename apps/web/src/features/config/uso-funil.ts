const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

/** Uso do funil em texto curto: "12 leads · 1 conexão". */
export function resumoUso(leads: number, conexoes: number): string {
  if (leads === 0 && conexoes === 0) return 'Sem leads'
  const partes = [plural(leads, 'lead', 'leads')]
  if (conexoes > 0) partes.push(plural(conexoes, 'conexão', 'conexões'))
  return partes.join(' · ')
}

/** Por que o funil não pode ser excluído (null = pode). */
export function motivoBloqueio(leads: number, conexoes: number): string | null {
  if (leads > 0 && conexoes > 0) {
    return `Tem ${plural(leads, 'lead', 'leads')} e ${plural(conexoes, 'conexão', 'conexões')}. Mova os leads e troque o funil da conexão antes de excluir.`
  }
  if (leads > 0) return `Tem ${plural(leads, 'lead', 'leads')}. Mova os leads para outro funil antes de excluir.`
  if (conexoes > 0) {
    return `É o funil de entrada de ${plural(conexoes, 'conexão', 'conexões')}. Troque o funil da conexão antes de excluir.`
  }
  return null
}
