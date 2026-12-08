/**
 * Log estruturado em uma linha JSON. Nunca passe token, apikey, base64 nem corpo de webhook aqui.
 */
export interface Logger {
  info(msg: string, extra?: Record<string, unknown>): void;
  warn(msg: string, extra?: Record<string, unknown>): void;
  error(msg: string, extra?: Record<string, unknown>): void;
}

function escrever(nivel: string, msg: string, extra?: Record<string, unknown>) {
  const linha = JSON.stringify({ nivel, msg, ...extra, em: new Date().toISOString() });
  if (nivel === 'error') console.error(linha);
  else console.log(linha);
}

export const logConsole: Logger = {
  info: (m, e) => escrever('info', m, e),
  warn: (m, e) => escrever('warn', m, e),
  error: (m, e) => escrever('error', m, e),
};

export const logSilencioso: Logger = { info: () => {}, warn: () => {}, error: () => {} };

/**
 * Descreve um erro para o log sem carregar payloads. Se a causa for um erro do Postgres/PostgREST,
 * registra só `code` e `message` dele (nunca `details`, que pode ter valores de linha).
 */
export function descreverErro(e: unknown): Record<string, unknown> {
  if (e instanceof Error) {
    const extra = e as Error & { code?: unknown; status?: unknown; tipo?: unknown; codigo?: unknown };
    const saida: Record<string, unknown> = {
      erro: e.message,
      nome: e.name,
      codigo: extra.codigo ?? extra.code,
      status: extra.status,
      tipo: extra.tipo,
    };
    const pg = erroPostgres(e.cause);
    if (pg) saida.pg = pg;
    return saida;
  }
  const pg = erroPostgres(e);
  if (pg) return { erro: 'erro do banco', pg };
  return { erro: String(e) };
}

function erroPostgres(c: unknown): { code: unknown; message: unknown } | null {
  if (!c || typeof c !== 'object') return null;
  const o = c as { code?: unknown; message?: unknown };
  if (o.code === undefined && o.message === undefined) return null;
  return { code: o.code, message: o.message };
}
