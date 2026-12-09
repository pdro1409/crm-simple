import { Router } from 'express';
import { z } from 'zod';
import { exigir, membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez } from '../db/cliente.js';
import { MAX_MENSAGEM_FORA_HORARIO, MENSAGEM_FORA_HORARIO_PADRAO } from '../fora-horario.js';
import { texto, validar } from '../validacao.js';

const corpo = z.object({
  ativo: z.boolean(),
  mensagem: texto(MAX_MENSAGEM_FORA_HORARIO),
});

interface RespostaForaHorario {
  ativo: boolean;
  mensagem: string;
  /** null = nunca salva (desligada, com o texto padrão). */
  atualizadoEm: string | null;
}

/**
 * Configurações › Horário comercial › "Responder fora do horário".
 * Ler: quem vê ou edita automações (mesma regra da RLS). Salvar: automacoes.editar, a mesma do horário comercial.
 */
export function rotasForaHorario(deps: Deps): Router {
  const r = Router();

  r.get('/resposta-fora-horario', exigir('automacoes.editar', 'automacoes.ver'), async (_req, res) => {
    const membro = membroDe(res);
    const linha = talvez(
      await deps.supabase
        .from('respostas_fora_horario')
        .select('ativo, mensagem, atualizado_em')
        .eq('conta_id', membro.contaId)
        .maybeSingle(),
    );
    const resposta: RespostaForaHorario = linha
      ? { ativo: linha.ativo, mensagem: linha.mensagem, atualizadoEm: linha.atualizado_em }
      : { ativo: false, mensagem: MENSAGEM_FORA_HORARIO_PADRAO, atualizadoEm: null };
    res.json(resposta);
  });

  r.put('/resposta-fora-horario', exigir('automacoes.editar'), async (req, res) => {
    const membro = membroDe(res);
    const { ativo, mensagem } = validar(corpo, req.body);
    const linha = ok(
      await deps.supabase
        .from('respostas_fora_horario')
        .upsert(
          { conta_id: membro.contaId, ativo, mensagem, atualizado_por: membro.usuarioId, atualizado_em: new Date().toISOString() },
          { onConflict: 'conta_id' },
        )
        .select('ativo, mensagem, atualizado_em')
        .single(),
    );
    const resposta: RespostaForaHorario = { ativo: linha.ativo, mensagem: linha.mensagem, atualizadoEm: linha.atualizado_em };
    res.json(resposta);
  });

  return r;
}
