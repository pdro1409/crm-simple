import type { Deps } from './deps.js';
import { ok } from './db/cliente.js';
import { descreverErro } from './log.js';
import { ErroReconfiguracao, reconfigurarWebhook } from './whatsapp/conexao.js';

export interface ResultadoReaplicar {
  total: number;
  ok: number;
  /** Inclui as que perderam para outra reconfiguração simultânea (`motivo: 'concorrente'`): rodar de novo. */
  falhas: { conexaoId: string; contaId: string; motivo: string }[];
}

const LOTE = 200;

/**
 * Reaplica o webhook de todas as conexões de todas as contas (reconfigurarWebhook: token da Evolution guardado,
 * eventos atuais do provedor, token de webhook novo). Idempotente: pode rodar de novo; uma conexão que falha não
 * para as outras e fica listada em `falhas`.
 */
export async function reaplicarWebhooks(deps: Deps): Promise<ResultadoReaplicar> {
  const resultado: ResultadoReaplicar = { total: 0, ok: 0, falhas: [] };
  for (let desde = 0; ; desde += LOTE) {
    const conexoes = ok(
      await deps.supabase
        .from('conexoes')
        .select('id, conta_id, evolution_url, instancia')
        .order('id')
        .range(desde, desde + LOTE - 1),
    );
    for (const conexao of conexoes) {
      resultado.total += 1;
      try {
        if ((await reconfigurarWebhook(deps, conexao)) === 'concorrente') {
          resultado.falhas.push({ conexaoId: conexao.id, contaId: conexao.conta_id, motivo: 'concorrente' });
          continue;
        }
        resultado.ok += 1;
        deps.log.info('webhook reaplicado', { conexaoId: conexao.id, contaId: conexao.conta_id });
      } catch (e) {
        const motivo = e instanceof ErroReconfiguracao ? e.tipo : 'erro';
        resultado.falhas.push({ conexaoId: conexao.id, contaId: conexao.conta_id, motivo });
        deps.log.warn('falha ao reaplicar o webhook', { conexaoId: conexao.id, contaId: conexao.conta_id, ...descreverErro(e) });
      }
    }
    if (conexoes.length < LOTE) break;
  }
  return resultado;
}
