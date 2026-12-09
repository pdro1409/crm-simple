import { z } from 'zod';

export interface Config {
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  cryptoKey: Buffer;
  apiUrl: string;
  webOrigin: string;
  port: number;
  /** PERMITIR_URL_PRIVADA=1 desliga a checagem de IP da URL da Evolution. Só dev e teste. */
  permitirUrlPrivada: boolean;
  /** AGENDADAS_INTERVALO_MS: intervalo do loop do agendador. 0 desliga (testes, ou um segundo dyno). */
  agendadasIntervaloMs: number;
  /** AUTOMACOES_WORKER=1 liga o worker de automações dentro do processo web. */
  automacoesWorker: boolean;
}

const esquema = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  CRYPTO_KEY: z
    .string()
    .min(1)
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'CRYPTO_KEY precisa ter 32 bytes em base64'),
  API_URL: z.url(),
  WEB_ORIGIN: z.url(),
  PORT: z.coerce.number().int().positive().default(3000),
  PERMITIR_URL_PRIVADA: z.enum(['0', '1', '']).optional(),
  AGENDADAS_INTERVALO_MS: z.coerce.number().int().min(0).default(30_000),
  AUTOMACOES_WORKER: z.enum(['0', '1', '']).optional(),
});

export function lerConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = esquema.safeParse(env);
  if (!r.success) {
    const campos = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuração inválida: ${campos}`);
  }
  const e = r.data;
  return {
    supabaseUrl: e.SUPABASE_URL,
    supabaseServiceRoleKey: e.SUPABASE_SERVICE_ROLE_KEY,
    cryptoKey: Buffer.from(e.CRYPTO_KEY, 'base64'),
    apiUrl: e.API_URL.replace(/\/+$/, ''),
    webOrigin: e.WEB_ORIGIN.replace(/\/+$/, ''),
    port: e.PORT,
    permitirUrlPrivada: e.PERMITIR_URL_PRIVADA === '1',
    agendadasIntervaloMs: e.AGENDADAS_INTERVALO_MS,
    automacoesWorker: e.AUTOMACOES_WORKER === '1',
  };
}
