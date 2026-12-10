/** Eixo Y "redondo": topo e marcas em passos 1, 2 ou 5 × 10ⁿ (no máximo 4 marcas acima de zero). */
export function escalaY(maximo: number): { topo: number; marcas: number[] } {
  if (maximo <= 0) return { topo: 1, marcas: [0, 1] }
  const bruto = maximo / 4
  const potencia = 10 ** Math.floor(Math.log10(bruto))
  const passo = Math.max(1, ([1, 2, 5, 10].map((m) => m * potencia).find((p) => p >= bruto) ?? 10 * potencia))
  const topo = Math.ceil(maximo / passo) * passo
  const marcas: number[] = []
  for (let v = 0; v <= topo + passo / 2; v += passo) marcas.push(v)
  return { topo, marcas }
}

/** Índices dos rótulos do eixo X: até `maximo` rótulos espaçados por igual, sempre com o primeiro e o último. */
export function indicesRotulos(n: number, maximo: number): number[] {
  if (n <= 0) return []
  if (n <= maximo) return Array.from({ length: n }, (_, i) => i)
  const passo = Math.ceil((n - 1) / (maximo - 1))
  const r: number[] = []
  for (let i = 0; i < n - 1; i += passo) r.push(i)
  // O último entra; o penúltimo sai se ficaria colado nele.
  if (r.length > 1 && n - 1 - r[r.length - 1]! < passo / 2) r.pop()
  r.push(n - 1)
  return r
}
