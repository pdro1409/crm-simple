/**
 * Comando interno: reaplica o webhook da Evolution em todas as conexões de todas as contas, com a lista de eventos
 * atual (rodar uma vez depois do deploy que muda os eventos; docs/plano-fundacao.md). Idempotente.
 *
 *   pnpm --filter api reaplicar-webhooks
 *
 * Usa as mesmas variáveis de ambiente da API (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRYPTO_KEY, API_URL, ...).
 * O token da Evolution é decifrado só neste processo e nunca é impresso.
 */
import { montarDeps } from '../app.js';
import { lerConfig } from '../config.js';
import { criarCripto } from '../cripto.js';
import { criarSupabaseAdmin } from '../db/cliente.js';
import { logConsole } from '../log.js';
import { reaplicarWebhooks } from '../reaplicar-webhooks.js';
import { criarProvedorEvolution } from '../whatsapp/evolution.js';

async function main() {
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
  const r = await reaplicarWebhooks(deps);
  console.log(`Webhooks reaplicados: ${r.ok} de ${r.total}.`);
  if (r.falhas.length > 0) {
    console.error(`Falharam ${r.falhas.length} (rode de novo depois de conferir a Evolution):`);
    for (const f of r.falhas) console.error(`  conexão ${f.conexaoId} (conta ${f.contaId}): ${f.motivo}`);
    process.exitCode = 1;
  }
}

main().catch((e: unknown) => {
  console.error(`Erro inesperado: ${(e as Error)?.message ?? String(e)}`);
  process.exitCode = 1;
});
