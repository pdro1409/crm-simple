import { execSync } from 'node:child_process';
import type { TestProject } from 'vitest/node';

/** Lê URL e chaves do Supabase LOCAL. Nunca aponta para um projeto remoto. */
export default function setup(project: TestProject) {
  let url = process.env.TEST_SUPABASE_URL;
  let anon = process.env.TEST_SUPABASE_ANON_KEY;
  let service = process.env.TEST_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) {
    const saida = execSync('npx -y supabase@latest status -o env', {
      cwd: new URL('../../..', import.meta.url).pathname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const env = Object.fromEntries(
      saida
        .split('\n')
        .map((l) => /^([A-Z_]+)="?(.*?)"?$/.exec(l.trim()))
        .filter((m): m is RegExpExecArray => m !== null)
        .map((m) => [m[1], m[2]]),
    );
    url = env.API_URL;
    anon = env.ANON_KEY;
    service = env.SERVICE_ROLE_KEY;
  }
  if (!url || !anon || !service) throw new Error('Supabase local não está rodando (npx supabase start).');
  const host = new URL(url).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`Os testes de integração só rodam contra o Supabase local (recebido: ${host}).`);
  }
  project.provide('supabaseUrl', url);
  project.provide('supabaseAnonKey', anon);
  project.provide('supabaseServiceKey', service);
}

declare module 'vitest' {
  export interface ProvidedContext {
    supabaseUrl: string;
    supabaseAnonKey: string;
    supabaseServiceKey: string;
  }
}
