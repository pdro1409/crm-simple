import { Router } from 'express';
import { z } from 'zod';
import { carregarAcesso, conversaVisivel, conversasVisiveisDoLead, podeAtender, podeTransferir } from '../acesso.js';
import { carregarMembro, exigir, exigirAdmin, membroDe, type Membro } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, type Linha } from '../db/cliente.js';
import { conflito, invalido, naoEncontrado, proibido } from '../erros.js';
import { descreverErro } from '../log.js';
import { removerMidia } from '../midia.js';
import { esquemaUuid, idDe, validar } from '../validacao.js';

/** Teto de ids por chamada de "Finalizar todas desta aba" (o mesmo de finalizar_atendimentos_em_massa). */
export const MAX_FINALIZAR_EM_MASSA = 1000;

/** Só o atendimento: o responsável anterior vem do banco (evento da finalização); outro campo é ignorado. */
const corpoDesfazer = z.object({ atendimento_id: esquemaUuid });
/** Prazo da espera: instante ISO com fuso, ou null/ausente (sem prazo). O banco confere futuro e até 1 ano. */
const corpoEspera = z.object({ ate: z.iso.datetime({ offset: true }).nullable().optional() });
const corpoEmMassa = z.object({
  conversa_ids: z
    .array(esquemaUuid)
    .min(1, 'Envie ao menos uma conversa.')
    .max(MAX_FINALIZAR_EM_MASSA, `Envie no máximo ${MAX_FINALIZAR_EM_MASSA} conversas por vez.`),
});
const corpoAtendente = z.object({ usuario_id: esquemaUuid });

const comResponsavel = () => conflito('conversa_com_responsavel', 'A conversa já tem responsável.');
/** situacao_invalida (55000) de atribuir_responsavel_conversa: conversa finalizada ou arquivada. */
const MSG_ATENDENTE = { '55000': 'Reabra a conversa para trocar o atendente.' };

/**
 * Troca o atendente (responsável) de uma conversa já conferida como visível, com as regras de sempre:
 *  - "Assumir" (o próprio membro, conversa sem responsável): basta ver a conversa; 409 se alguém assumiu antes;
 *  - transferir: `podeTransferir` na conversa (403) e `podeAtender` no destino (422 usuario_invalido / usuario_sem_acesso).
 * O membro que fez a ação vai no evento `atendente_alterado` (p_autor_id).
 */
export async function trocarAtendente(
  deps: Deps,
  membro: Membro,
  conversa: Linha<'conversas'>,
  usuarioId: string,
): Promise<Linha<'conversas'>> {
  if (usuarioId === membro.usuarioId && conversa.responsavel_id === null) {
    return assumirConversa(deps, membro, conversa);
  }
  if (usuarioId === conversa.responsavel_id) return conversa;
  if (!podeTransferir(await carregarAcesso(deps, membro), conversa)) {
    throw proibido('Você não tem permissão para transferir conversas deste número.');
  }
  // Destino: acesso total, ou o número da conversa e mensagens.ver (mesma regra do rodízio).
  const destino = await carregarMembro(deps, usuarioId, membro.contaId);
  if (!destino) throw invalido('usuario_invalido', 'O usuário de destino não é membro desta conta.');
  if (!podeAtender(await carregarAcesso(deps, destino), conversa.conexao_id)) {
    throw invalido('usuario_sem_acesso', 'O usuário de destino não atende este número ou o cargo dele não dá acesso a Mensagens.');
  }
  const [atualizada] = ok(
    await deps.supabase.rpc('atribuir_responsavel_conversa', {
      p_conta_id: membro.contaId,
      p_conversa_id: conversa.id,
      p_usuario_id: usuarioId,
      p_autor_id: membro.usuarioId,
    }),
    MSG_ATENDENTE,
  );
  if (!atualizada) throw naoEncontrado('Conversa não encontrada.');
  return atualizada;
}

/** "Assumir": só conversa sem responsável (409 se alguém assumiu antes). */
export async function assumirConversa(deps: Deps, membro: Membro, conversa: Linha<'conversas'>): Promise<Linha<'conversas'>> {
  if (conversa.responsavel_id) throw comResponsavel();
  // Pela função: trava advisory → lead → conversa (o trigger do atendente principal do lead mexe no lead).
  const linhas = ok(
    await deps.supabase.rpc('atribuir_responsavel_conversa', {
      p_conta_id: membro.contaId,
      p_conversa_id: conversa.id,
      p_usuario_id: membro.usuarioId,
      p_so_sem_responsavel: true,
      p_autor_id: membro.usuarioId,
    }),
    MSG_ATENDENTE,
  );
  if (linhas.length === 0) throw comResponsavel();
  return linhas[0]!;
}

/**
 * Situação da conversa (docs/plano-fechar-conversas.md, "Atendimento"). Todas as transições, menos a em massa,
 * valem para quem pode responder a conversa: `mensagens.enviar` e a conversa visível (a mesma regra do envio).
 * Erros do banco: situacao_invalida (409), desfazer_expirado (409), prazo_invalido (422).
 */
export function rotasAtendimentos(deps: Deps): Router {
  const r = Router();
  const responder = exigir('mensagens.enviar');

  /** aberta | em espera → finalizada. Devolve o necessário para o "Desfazer". */
  r.post('/conversas/:id/finalizar', responder, async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const [linha] = ok(
      await deps.supabase.rpc('finalizar_atendimento', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_usuario_id: membro.usuarioId,
      }),
    );
    if (!linha) throw new Error('finalizar_atendimento não devolveu o atendimento');
    res.json({
      atendimento_id: linha.atendimento_id,
      numero: linha.numero,
      responsavel_anterior: linha.responsavel_anterior ?? null,
    });
  });

  /**
   * Desfaz a finalização (até 60 s no banco): reabre o mesmo atendimento com o responsável anterior, que o banco lê
   * do evento atendimento_finalizado (o corpo leva só `atendimento_id`).
   */
  r.post('/conversas/:id/desfazer-finalizacao', responder, async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const corpo = validar(corpoDesfazer, req.body);
    const [linha] = ok(
      await deps.supabase.rpc('desfazer_finalizacao', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_usuario_id: membro.usuarioId,
        p_atendimento_id: corpo.atendimento_id,
      }),
    );
    if (!linha) throw new Error('desfazer_finalizacao não devolveu o atendimento');
    res.json({ atendimento_id: linha.atendimento_id, numero: linha.numero });
  });

  /** aberta → em espera, ou troca o prazo de quem já está em espera. */
  r.post('/conversas/:id/espera', responder, async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const { ate } = validar(corpoEspera, req.body);
    ok(
      await deps.supabase.rpc('colocar_em_espera', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_usuario_id: membro.usuarioId,
        ...(ate ? { p_ate: new Date(ate).toISOString() } : {}),
      }),
    );
    res.status(204).end();
  });

  r.post('/conversas/:id/retomar', responder, async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    ok(
      await deps.supabase.rpc('retomar_atendimento', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_usuario_id: membro.usuarioId,
      }),
    );
    res.status(204).end();
  });

  /** finalizada → atendimento novo, com quem reabriu como responsável. */
  r.post('/conversas/:id/reabrir', responder, async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const [linha] = ok(
      await deps.supabase.rpc('reabrir_atendimento', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_usuario_id: membro.usuarioId,
      }),
    );
    if (!linha) throw new Error('reabrir_atendimento não devolveu o atendimento');
    res.json({ atendimento_id: linha.atendimento_id, numero: linha.numero });
  });

  /** Arquiva (finaliza o atendimento aberto) e cancela as agendadas pendentes; a mídia delas sai do bucket. */
  r.post('/conversas/:id/arquivar', responder, async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const [linha] = ok(
      await deps.supabase.rpc('arquivar_conversa', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_usuario_id: membro.usuarioId,
      }),
    );
    if (!linha) throw new Error('arquivar_conversa não devolveu o atendimento');
    const canceladas = linha.agendadas_canceladas ?? [];
    await removerMidiaDasAgendadas(deps, membro.contaId, canceladas);
    res.json({ atendimento_id: linha.atendimento_id, numero: linha.numero, agendadas_canceladas: canceladas });
  });

  /** arquivada → finalizada. */
  r.post('/conversas/:id/desarquivar', responder, async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    ok(
      await deps.supabase.rpc('desarquivar_conversa', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_usuario_id: membro.usuarioId,
      }),
    );
    res.status(204).end();
  });

  /**
   * "Finalizar todas desta aba": só administrador (que vê todas as conversas da conta). O banco ignora ids de outra
   * conta e conversas que não estão abertas ou em espera. Devolve quantas finalizou.
   */
  r.post('/conversas/finalizar-em-massa', exigirAdmin, async (req, res) => {
    const membro = membroDe(res);
    const { conversa_ids } = validar(corpoEmMassa, req.body);
    const finalizadas = ok(
      await deps.supabase.rpc('finalizar_atendimentos_em_massa', {
        p_conta_id: membro.contaId,
        p_usuario_id: membro.usuarioId,
        p_conversa_ids: [...new Set(conversa_ids)],
      }),
    );
    res.json({ finalizadas: finalizadas ?? 0 });
  });

  /**
   * Atendente pelo funil e pela tela de Leads: troca o responsável da conversa mais recente do lead que o membro vê,
   * entre as abertas ou em espera (mesmas regras de assumir e transferir). 404 se o lead não tem conversa visível;
   * 409 situacao_invalida se todas as visíveis estão finalizadas ou arquivadas.
   */
  r.post('/leads/:id/atendente', exigir('mensagens.ver'), async (req, res) => {
    const membro = membroDe(res);
    const leadId = idDe(req);
    const { usuario_id } = validar(corpoAtendente, req.body);
    const visiveis = await conversasVisiveisDoLead(deps, membro, leadId);
    if (visiveis.length === 0) throw naoEncontrado('O lead não tem conversa que você possa ver.');
    // A mais recente entre as abertas ou em espera (a lista já vem da mais recente para a mais antiga).
    const conversa = visiveis.find((c) => c.situacao === 'aberta' || c.situacao === 'em_espera');
    if (!conversa) throw conflito('situacao_invalida', MSG_ATENDENTE['55000']);
    await trocarAtendente(deps, membro, conversa, usuario_id);
    res.json({ conversa_id: conversa.id });
  });

  return r;
}

/** Remove do bucket a mídia das agendadas canceladas (falha vira log: a conversa já foi arquivada). */
async function removerMidiaDasAgendadas(deps: Deps, contaId: string, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    const linhas = ok(
      await deps.supabase
        .from('mensagens_agendadas')
        .select('id, midia_path')
        .eq('conta_id', contaId)
        .eq('status', 'cancelada')
        .in('id', ids)
        .not('midia_path', 'is', null),
    );
    await Promise.all(
      linhas.map((a) =>
        removerMidia(deps, a.midia_path as string).catch((e) =>
          deps.log.warn('falha ao remover a mídia da agendada cancelada', { agendadaId: a.id, ...descreverErro(e) }),
        ),
      ),
    );
  } catch (e) {
    deps.log.warn('falha ao remover a mídia das agendadas canceladas', descreverErro(e));
  }
}
