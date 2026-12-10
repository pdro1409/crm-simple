const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`

/** Uso do funil em texto curto: "12 negócios · 1 conexão". */
export function resumoUso(negocios: number, conexoes: number): string {
  if (negocios === 0 && conexoes === 0) return 'Sem negócios'
  const partes = [plural(negocios, 'negócio', 'negócios')]
  if (conexoes > 0) partes.push(plural(conexoes, 'conexão', 'conexões'))
  return partes.join(' · ')
}

/** Por que o funil não pode ser excluído (null = pode). */
export function motivoBloqueio(negocios: number, conexoes: number): string | null {
  if (negocios > 0 && conexoes > 0) {
    return `Tem ${plural(negocios, 'negócio', 'negócios')} e ${plural(conexoes, 'conexão', 'conexões')}. Mova os negócios e troque o funil da conexão antes de excluir.`
  }
  if (negocios > 0) return `Tem ${plural(negocios, 'negócio', 'negócios')}. Mova os negócios para outro funil antes de excluir.`
  if (conexoes > 0) {
    return `É o funil de entrada de ${plural(conexoes, 'conexão', 'conexões')}. Troque o funil da conexão antes de excluir.`
  }
  return null
}
