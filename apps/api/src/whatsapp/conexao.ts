import { gerarTokenWebhook, sha256 } from '../cripto.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Linha } from '../db/cliente.js';
import { ErroApi, invalido, naoEncontrado } from '../erros.js';
import { descreverErro } from '../log.js';
import { ErroProvedor, type ProvedorWhatsApp } from './provedor.js';

type ConexaoProvedor = Pick<Linha<'conexoes'>, 'id' | 'conta_id' | 'evolution_url' | 'instancia'>;

/** Token cifrado da conexão (`conexao_segredos`); 404 se não existe. */
export async function segredoDaConexao(deps: Deps, conexao: Pick<ConexaoProvedor, 'id' | 'conta_id'>): Promise<string> {
  const segredo = talvez(
    await deps.supabase.from('conexao_segredos').select('token_cifrado').eq('conexao_id', conexao.id).eq('conta_id', conexao.conta_id).maybeSingle(),
  );
  if (!segredo) throw naoEncontrado('Segredo da conexão não encontrado.');
  return segredo.token_cifrado;
}

/** Monta o provedor com o token já lido (`segredoDaConexao`), decifrando-o. */
export function montarProvedor(deps: Deps, conexao: ConexaoProvedor, tokenCifrado: string): ProvedorWhatsApp {
  return deps.provedor({
    evolutionUrl: conexao.evolution_url,
    instancia: conexao.instancia,
    token: deps.cripto.decifrar(tokenCifrado),
  });
}

/** Monta o provedor de uma conexão, decifrando o token guardado. */
export async function provedorDaConexao(deps: Deps, conexao: ConexaoProvedor): Promise<ProvedorWhatsApp> {
  return montarProvedor(deps, conexao, await segredoDaConexao(deps, conexao));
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

/** Falha de configuração do webhook na Evolution, separando recusa (ela respondeu e não aceitou) de inacessível. */
export type MotivoFalhaWebhook = 'evolution_recusou' | 'evolution_inacessivel';

export function motivoFalhaWebhook(e: unknown): MotivoFalhaWebhook {
  if (e instanceof ErroProvedor && (e.tipo === 'rede' || e.tipo === 'timeout' || e.tipo === 'url_bloqueada')) {
    return 'evolution_inacessivel';
  }
  return 'evolution_recusou';
}

/** Erro 422 da API para a falha de configuração do webhook. */
export function erroWebhookNaoConfigurado(e: unknown): ErroApi {
  return motivoFalhaWebhook(e) === 'evolution_inacessivel'
    ? invalido('evolution_inacessivel', 'Não foi possível falar com a Evolution para configurar o webhook. Confira se o servidor está no ar.')
    : invalido('webhook_nao_configurado', 'A Evolution recusou a configuração do webhook.');
}

export type MotivoReconfiguracao = MotivoFalhaWebhook | 'hash_nao_gravado';

export class ErroReconfiguracao extends Error {
  constructor(
    readonly tipo: MotivoReconfiguracao,
    mensagem: string,
    options?: { cause?: unknown },
  ) {
    super(mensagem, options);
    this.name = 'ErroReconfiguracao';
  }
}

/**
 * `aplicado`: webhook novo na Evolution e hash gravado. `concorrente`: outra reconfiguração gravou antes; os eventos
 * podem estar recusados até rodar de novo.
 */
export type ResultadoReconfiguracao = 'aplicado' | 'concorrente';

/**
 * Reaplica o webhook na Evolution com o token guardado em conexao_segredos (decifrado só aqui, no servidor) e a
 * lista de eventos atual do provedor. O token do webhook não é recuperável (só o hash fica guardado): um novo é
 * gerado e o hash só é gravado depois que a Evolution aceitou.
 *
 * Não serializa as chamadas à Evolution: o hash é lido antes e o novo só é gravado se o guardado ainda for o lido
 * (`webhook_token_hash` é not null, então `=` equivale a `is not distinct from`). Se outra reconfiguração gravou
 * antes, nada é sobrescrito e o resultado é `concorrente`. Como a Evolution pode ter ficado com o webhook desta
 * chamada e o banco com o hash da outra, `concorrente` significa que os eventos podem estar recusados (401) até
 * reaplicar o webhook de novo.
 */
export async function reconfigurarWebhook(
  deps: Deps,
  conexao: Pick<Linha<'conexoes'>, 'id' | 'conta_id' | 'evolution_url' | 'instancia'>,
): Promise<ResultadoReconfiguracao> {
  const lido = talvez(
    await deps.supabase
      .from('conexao_segredos')
      .select('webhook_token_hash')
      .eq('conexao_id', conexao.id)
      .eq('conta_id', conexao.conta_id)
      .maybeSingle(),
  );
  if (!lido) throw naoEncontrado('Segredo da conexão não encontrado.');
  const provedor = await provedorDaConexao(deps, conexao);
  const token = gerarTokenWebhook();
  try {
    await provedor.configurarWebhook(urlWebhook(deps.config.apiUrl, conexao.id, token), token);
  } catch (e) {
    const motivo = motivoFalhaWebhook(e);
    throw new ErroReconfiguracao(
      motivo,
      motivo === 'evolution_inacessivel'
        ? 'Não foi possível falar com a Evolution para configurar o webhook.'
        : 'A Evolution recusou a configuração do webhook.',
      { cause: e },
    );
  }

  let gravadas: { conexao_id: string }[];
  try {
    gravadas = ok(
      await deps.supabase
        .from('conexao_segredos')
        .update({ webhook_token_hash: sha256(token) })
        .eq('conexao_id', conexao.id)
        .eq('conta_id', conexao.conta_id)
        .eq('webhook_token_hash', lido.webhook_token_hash)
        .select('conexao_id'),
    );
  } catch (e) {
    const mensagem =
      'A Evolution aceitou o webhook novo, mas o hash do token não foi gravado: os eventos serão recusados (401) até reaplicar o webhook.';
    deps.log.error(mensagem, { conexaoId: conexao.id, contaId: conexao.conta_id, ...descreverErro(e) });
    throw new ErroReconfiguracao('hash_nao_gravado', mensagem, { cause: e });
  }
  if (gravadas.length === 0) {
    deps.log.warn('reconfiguração do webhook concorrente: outra gravou o token antes; nada sobrescrito', {
      conexaoId: conexao.id,
      contaId: conexao.conta_id,
    });
    return 'concorrente';
  }
  return 'aplicado';
}
