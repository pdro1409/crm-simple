import { criarApp } from './app.js';
import { lerConfig } from './config.js';
import { criarCripto } from './cripto.js';
import { criarSupabaseAdmin } from './db/cliente.js';
import { logConsole } from './log.js';
import { criarAgendador } from './tarefas.js';
import { criarProvedorEvolution } from './whatsapp/evolution.js';

/** O Heroku manda SIGKILL 30 s depois do SIGTERM. */
const ESPERA_TAREFAS_MS = 25_000;

const config = lerConfig();
const urlSegura = { permitirPrivada: config.permitirUrlPrivada };
if (urlSegura.permitirPrivada) {
  logConsole.warn('PERMITIR_URL_PRIVADA=1: a checagem de IP da URL da Evolution está desligada (só para dev e teste)');
}
const agendador = criarAgendador(logConsole);
const app = criarApp({
  supabase: criarSupabaseAdmin(config.supabaseUrl, config.supabaseServiceRoleKey),
  provedor: (dados) => criarProvedorEvolution(dados, urlSegura),
  cripto: criarCripto(config.cryptoKey),
  config: { apiUrl: config.apiUrl, webOrigin: config.webOrigin },
  log: logConsole,
  agendar: agendador.agendar,
  urlSegura,
});

const server = app.listen(config.port, () => {
  logConsole.info('API no ar', { porta: config.port });
});

let desligando = false;
process.on('SIGTERM', () => {
  if (desligando) return;
  desligando = true;
  logConsole.info('SIGTERM: parando de aceitar conexões e esperando as mídias pendentes');
  server.close();
  void agendador.aguardar(ESPERA_TAREFAS_MS).then((restantes) => {
    if (restantes > 0) logConsole.warn('saindo com tarefas de mídia pendentes', { restantes });
    process.exit(0);
  });
});
