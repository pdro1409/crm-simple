/**
 * Insere `trecho` na seleção [inicio, fim) de `texto` (substitui o que estiver selecionado) e devolve
 * o texto novo e a posição do cursor logo depois do trecho. Seleção inválida cai no fim do texto.
 */
export function inserirNoCursor(
  texto: string,
  inicio: number | null | undefined,
  fim: number | null | undefined,
  trecho: string,
): { texto: string; cursor: number } {
  const tamanho = texto.length
  const a = inicio == null || inicio < 0 || inicio > tamanho ? tamanho : inicio
  const bBruto = fim == null || fim < a || fim > tamanho ? a : fim
  const novo = texto.slice(0, a) + trecho + texto.slice(bBruto)
  return { texto: novo, cursor: a + trecho.length }
}
