/**
 * Espera todas as promessas (consultas independentes saem juntas, numa ida só ao Supabase) e, se alguma falhou,
 * lança o erro da primeira na ordem dos argumentos, não a que falhou antes no tempo. Assim a resposta de erro é a
 * mesma de quando as consultas rodavam em série (ex.: 404 da conversa antes do 422 da citação).
 */
export async function emOrdem<T extends readonly unknown[]>(
  ...promessas: { [K in keyof T]: PromiseLike<T[K]> }
): Promise<T> {
  const resultados = await Promise.allSettled(promessas);
  for (const r of resultados) if (r.status === 'rejected') throw r.reason;
  return resultados.map((r) => (r as PromiseFulfilledResult<unknown>).value) as unknown as T;
}

/**
 * Consulta que começa antes de alguém aguardá-la. Já sai com quem trate a rejeição: se a requisição parar antes
 * (ex.: 403 sem membro), a falha não vira `unhandledRejection` e não derruba o processo. Quem aguardar recebe o erro.
 */
export function antecipar<T>(p: Promise<T>): Promise<T> {
  p.catch(() => {});
  return p;
}
