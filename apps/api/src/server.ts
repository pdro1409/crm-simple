import { executarCicloAgendador, iniciarLoopAgendadas, type LoopAgendadas } from './agendadas.js';
import { criarApp, montarDeps } from './app.js';
import { criarWorker } from './automacoes/worker.js';
import { lerConfig } from './config.js';
import { criarCripto } from './cripto.js';
import { criarSupabaseAdmin } from './db/cliente.js';
import { criarServicosIa } from './ia/provedores.js';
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
const deps = montarDeps({
  supabase: criarSupabaseAdmin(config.supabaseUrl, config.supabaseServiceRoleKey),
  provedor: (dados) => criarProvedorEvolution(dados, urlSegura),
  cripto: criarCripto(config.cryptoKey),
  config: { apiUrl: config.apiUrl, webOrigin: config.webOrigin },
  log: logConsole,
  agendar: agendador.agendar,
  urlSegura,
  ia: criarServicosIa(config),
});
const app = criarApp(deps);

// AUTOMACOES_WORKER=1: o worker de automações roda dentro do processo web.
const worker = config.automacoesWorker ? criarWorker(deps) : null;
worker?.iniciar();

const server = app.listen(config.port, () => {
  logConsole.info('API no ar', {
    porta: config.port,
    workerAutomacoes: !!worker,
    iaTexto: !!deps.ia.texto,
    iaTranscricao: !!deps.ia.transcricao,
  });
});

// Mensagens agendadas e prazos de espera das conversas: loop no próprio processo web (sem worker).
// AGENDADAS_INTERVALO_MS=0 desliga.
const loopAgendadas: LoopAgendadas | null =
  config.agendadasIntervaloMs > 0
    ? iniciarLoopAgendadas(deps, { intervaloMs: config.agendadasIntervaloMs, ciclo: (parando) => executarCicloAgendador(deps, { parando }) })
    : null;
if (!loopAgendadas) logConsole.warn('AGENDADAS_INTERVALO_MS=0: o agendador de mensagens e de esperas está desligado');

let desligando = false;
process.on('SIGTERM', () => {
  if (desligando) return;
  desligando = true;
  logConsole.info('SIGTERM: parando de aceitar conexões, o agendador e esperando as tarefas pendentes');
  server.close();
  const inicio = Date.now();
  const restante = () => Math.max(0, ESPERA_TAREFAS_MS - (Date.now() - inicio));
  // Agendadas: o ciclo em andamento termina a agendada atual e devolve as outras reservadas para
  // 'pendente'; o que passar do prazo fica 'enviando' e vira 'falhou' em 10 min.
  const pararLoop = Promise.race([
    loopAgendadas?.parar() ?? Promise.resolve(),
    new Promise<void>((r) => setTimeout(r, ESPERA_TAREFAS_MS).unref()),
  ]);
  // Automações: o worker termina o lote atual; o lease protege o que ficar pela metade.
  const pararWorker = (worker ? worker.parar(ESPERA_TAREFAS_MS) : Promise.resolve(true)).then((terminou) => {
    if (!terminou) logConsole.warn('saindo com lote de automações pela metade (o lease protege)');
  });
  void Promise.all([pararLoop, pararWorker])
    .then(() => agendador.aguardar(restante()))
    .then((restantes) => {
      if (restantes > 0) logConsole.warn('saindo com tarefas de mídia pendentes', { restantes });
      process.exit(0);
    });
});
