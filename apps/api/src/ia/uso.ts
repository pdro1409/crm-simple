import type { Deps } from '../deps.js';
import { ok, type Enum } from '../db/cliente.js';
import { ErroApi } from '../erros.js';

/**
 * Limites de uso de IA, em duas cotas separadas (dia de America/Sao_Paulo):
 * atendentes (Melhorar + Copiloto) e transcrição (não gasta a cota dos atendentes).
 */
export interface LimitesIa {
  /** Melhorar + Copiloto, por empresa, por dia. */
  porDia: number;
  /** Melhorar + Copiloto, por usuário, por minuto. */
  porMinuto: number;
  /** Transcrição, por empresa, por dia. */
  transcricaoPorDia: number;
  /** Transcrição, por conversa, por dia. */
  transcricaoPorConversa: number;
}

export const LIMITES_IA_PADRAO: LimitesIa = { porDia: 500, porMinuto: 20, transcricaoPorDia: 500, transcricaoPorConversa: 30 };

export const MSG_LIMITE_DIARIO = 'Limite diário de IA atingido, volta amanhã.';
export const MSG_LIMITE_MINUTO = 'Muitos pedidos de IA em pouco tempo. Aguarde um minuto e tente de novo.';

export type ResultadoUso = 'ok' | 'limite_diario' | 'limite_minuto';
export type ResultadoUsoTranscricao = 'ok' | 'limite_diario' | 'limite_conversa';

type TipoAtendente = Exclude<Enum<'ia_uso_tipo'>, 'transcricao'>;

/** Cota dos atendentes (Melhorar, Copiloto): confere os limites e registra o uso (consumir_uso_ia). */
export async function consumirUso(deps: Deps, contaId: string, usuarioId: string, tipo: TipoAtendente): Promise<ResultadoUso> {
  const r = ok(
    await deps.supabase.rpc('consumir_uso_ia', {
      p_conta_id: contaId,
      p_usuario_id: usuarioId,
      p_tipo: tipo,
      p_limite_dia: deps.limitesIa.porDia,
      p_limite_minuto: deps.limitesIa.porMinuto,
    }),
  );
  return r as ResultadoUso;
}

/** Cota da transcrição (por empresa e por conversa, por dia): consumir_uso_transcricao. */
export async function consumirUsoTranscricao(deps: Deps, contaId: string, conversaId: string): Promise<ResultadoUsoTranscricao> {
  const r = ok(
    await deps.supabase.rpc('consumir_uso_transcricao', {
      p_conta_id: contaId,
      p_conversa_id: conversaId,
      p_limite_dia: deps.limitesIa.transcricaoPorDia,
      p_limite_conversa: deps.limitesIa.transcricaoPorConversa,
    }),
  );
  return r as ResultadoUsoTranscricao;
}

/** Como consumirUso, mas estourar o limite vira 429 com a mensagem para a tela. */
export async function exigirUso(deps: Deps, contaId: string, usuarioId: string, tipo: TipoAtendente): Promise<void> {
  const r = await consumirUso(deps, contaId, usuarioId, tipo);
  if (r === 'limite_diario') throw new ErroApi(429, 'ia_limite_diario', MSG_LIMITE_DIARIO);
  if (r === 'limite_minuto') throw new ErroApi(429, 'ia_limite_minuto', MSG_LIMITE_MINUTO);
}
