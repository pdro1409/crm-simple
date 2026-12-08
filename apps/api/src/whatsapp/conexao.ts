import type { Deps } from '../deps.js';
import { talvez, type Linha } from '../db/cliente.js';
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
