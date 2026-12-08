/**
 * Entrypoint do worker de automações como processo próprio (futuro dyno `worker` do Procfile:
 * `worker: node apps/api/dist/worker.js`). Usa as mesmas variáveis de ambiente da API.
 */
import { montarDeps } from './app.js';
import { criarWorker } from './automacoes/worker.js';
import { lerConfig } from './config.js';
import { criarCripto } from './cripto.js';
import { criarSupabaseAdmin } from './db/cliente.js';
import { logConsole } from './log.js';
import { criarProvedorEvolution } from './whatsapp/evolution.js';

/** O Heroku manda SIGKILL 30 s depois do SIGTERM. */
const ESPERA_MS = 25_000;

const config = lerConfig();
const urlSegura = { permitirPrivada: config.permitirUrlPrivada };
const deps = montarDeps({
  supabase: criarSupabaseAdmin(config.supabaseUrl, config.supabaseServiceRoleKey),
  provedor: (dados) => criarProvedorEvolution(dados, urlSegura),
  cripto: criarCripto(config.cryptoKey),
  config: { apiUrl: config.apiUrl, webOrigin: config.webOrigin },
  log: logConsole,
  urlSegura,
});

const worker = criarWorker(deps);
worker.iniciar();
// O timer do worker usa unref; este intervalo mantém o processo vivo.
const vivo = setInterval(() => {}, 60_000);

let desligando = false;
process.on('SIGTERM', () => {
  if (desligando) return;
  desligando = true;
  logConsole.info('SIGTERM: worker de automações terminando o lote atual');
  void worker.parar(ESPERA_MS).then((terminou) => {
    if (!terminou) logConsole.warn('saindo com lote de automações pela metade (o lease protege)');
    clearInterval(vivo);
    process.exit(0);
  });
});
