import type { Deps } from '../deps.js';
import { ok, type Enum } from '../db/cliente.js';
import { descreverErro } from '../log.js';
import { limparTranscricao } from './textos.js';
import { consumirUsoTranscricao } from './uso.js';

/** Teto da transcrição gravada (a coluna tem check de 20000). */
export const LIMITE_TRANSCRICAO = 20_000;

/**
 * Transcreve um áudio recebido e grava o resultado na mensagem. Roda em segundo plano (depois do webhook responder).
 * Sem chave do Groq: não faz nada (status continua null). Gasta a cota da transcrição (por empresa e por conversa, por dia), não a dos
 * atendentes; estourou: status 'limite'. Qualquer falha depois do 'pendente' (provedor, RPC do limite, gravação): status 'erro' e um warn sem conteúdo.
 */
export async function transcreverAudio(
  deps: Deps,
  contaId: string,
  conversaId: string,
  mensagemId: string,
  audio: Buffer,
  mime: string,
): Promise<void> {
  const transcrever = deps.ia.transcricao;
  if (!transcrever) return;
  const gravar = async (campos: { transcricao_status: Enum<'transcricao_status'>; transcricao?: string | null }) => {
    ok(await deps.supabase.from('mensagens').update(campos).eq('id', mensagemId).eq('conta_id', contaId));
  };

  await gravar({ transcricao_status: 'pendente' });
  try {
    if ((await consumirUsoTranscricao(deps, contaId, conversaId)) !== 'ok') {
      await gravar({ transcricao_status: 'limite' });
      return;
    }
    const texto = limparTranscricao(await transcrever(audio, mime), LIMITE_TRANSCRICAO);
    await gravar({ transcricao_status: 'pronta', transcricao: texto });
  } catch (e) {
    // Provedor, RPC do limite ou gravação final: nunca deixa a mensagem presa em 'pendente' (melhor esforço).
    deps.log.warn('falha na transcrição do áudio', { mensagemId, ...descreverErro(e) });
    await gravar({ transcricao_status: 'erro' }).catch((e2) =>
      deps.log.error('falha ao marcar a transcrição com erro', { mensagemId, ...descreverErro(e2) }),
    );
  }
}
