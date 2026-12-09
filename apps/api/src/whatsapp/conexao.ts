import { gerarTokenWebhook, sha256 } from '../cripto.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Linha } from '../db/cliente.js';
import { naoEncontrado } from '../erros.js';
import type { ProvedorWhatsApp } from './provedor.js';

/** Monta o provedor de uma conexão, decifrando o token guardado. */
export async function provedorDaConexao(
  deps: Deps,
  conexao: Pick<Linha<'conexoes'>, 'id' | 'conta_id' | 'evolution_url' | 'instancia'>,
): Promise<ProvedorWhatsApp> {
  const segredo = talvez(
    await deps.supabase.from('conexao_segredos').select('token_cifrado').eq('conexao_id', conexao.id).eq('conta_id', conexao.conta_id).maybeSingle(),
  );
  if (!segredo) throw naoEncontrado('Segredo da conexão não encontrado.');
  return deps.provedor({
    evolutionUrl: conexao.evolution_url,
    instancia: conexao.instancia,
    token: deps.cripto.decifrar(segredo.token_cifrado),
  });
}

export async function conexaoDaConta(deps: Deps, contaId: string, conexaoId: string): Promise<Linha<'conexoes'>> {
  const c = talvez(
    await deps.supabase.from('conexoes').select('*').eq('id', conexaoId).eq('conta_id', contaId).maybeSingle(),
  );
  if (!c) throw naoEncontrado('Conexão não encontrada.');
  return c;
}

export function urlWebhook(apiUrl: string, conexaoId: string, token: string): string {
  return `${apiUrl}/webhooks/evolution/${conexaoId}?token=${token}`;
}

/**
 * Reaplica o webhook na Evolution com o token guardado em conexao_segredos (decifrado só aqui, no servidor) e a
 * lista de eventos atual do provedor. O token do webhook não é recuperável (só o hash fica guardado): um novo é
 * gerado e o hash só é gravado depois que a Evolution aceitou. Idempotente: rodar de novo só troca o token.
 */
export async function reconfigurarWebhook(
  deps: Deps,
  conexao: Pick<Linha<'conexoes'>, 'id' | 'conta_id' | 'evolution_url' | 'instancia'>,
): Promise<void> {
  const provedor = await provedorDaConexao(deps, conexao);
  const token = gerarTokenWebhook();
  await provedor.configurarWebhook(urlWebhook(deps.config.apiUrl, conexao.id, token), token);
  ok(
    await deps.supabase
      .from('conexao_segredos')
      .update({ webhook_token_hash: sha256(token) })
      .eq('conexao_id', conexao.id)
      .eq('conta_id', conexao.conta_id),
  );
}
