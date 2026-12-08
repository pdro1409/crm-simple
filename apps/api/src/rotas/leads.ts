import { Router } from 'express';
import { z } from 'zod';
import { carregarAcesso, leadVisivel, podeIniciar, podeVerConversa } from '../acesso.js';
import { membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez } from '../db/cliente.js';
import { conflito, naoEncontrado, proibido } from '../erros.js';
import { atualizarFotoLeadUnica, conexaoMaisRecenteDoLead } from '../foto-lead.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';
import { conexaoDaConta } from '../whatsapp/conexao.js';
import { CORES, criarOuAcharTag } from './tags.js';

const corpoNome = z.object({ nome: z.string().trim().max(120).nullable() });
const corpoMover = z.object({ etapaId: esquemaUuid });
const corpoIniciar = z.object({ conexaoId: esquemaUuid });
const corpoTag = z.union([
  z.object({ tagId: esquemaUuid }),
  z.object({ nome: texto(40), cor: z.enum(CORES) }),
]);

export function rotasLeads(deps: Deps): Router {
  const r = Router();

  r.patch('/leads/:id', async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const { nome } = validar(corpoNome, req.body);
    const atualizado = ok(
      await deps.supabase
        .from('leads')
        .update({ nome: nome || null })
        .eq('id', lead.id)
        .eq('conta_id', membro.contaId)
        .select('*')
        .single(),
    );
    res.json(atualizado);
  });

  r.post('/leads/:id/mover', async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const { etapaId } = validar(corpoMover, req.body);
    const etapa = talvez(
      await deps.supabase.from('etapas').select('id').eq('id', etapaId).eq('conta_id', membro.contaId).maybeSingle(),
    );
    if (!etapa) throw naoEncontrado('Etapa não encontrada.');
    ok(
      await deps.supabase.rpc('mover_lead', {
        p_conta_id: membro.contaId,
        p_lead_id: lead.id,
        p_etapa_id: etapa.id,
        p_motivo: 'manual',
        p_usuario_id: membro.usuarioId,
      }),
    );
    const atualizado = ok(
      await deps.supabase.from('leads').select('*').eq('id', lead.id).eq('conta_id', membro.contaId).single(),
    );
    res.json(atualizado);
  });

  /**
   * Inicia (ou devolve) a conversa do lead por uma conexão. Exige lead visível, `podeIniciar` na conexão e a
   * conexão conectada. A primeira mensagem vai depois por POST /api/conversas/:id/mensagens.
   */
  r.post('/leads/:id/conversas', async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const { conexaoId } = validar(corpoIniciar, req.body);
    const conexao = await conexaoDaConta(deps, membro.contaId, conexaoId);
    const acesso = await carregarAcesso(deps, membro);
    if (!podeIniciar(acesso, conexao.id)) throw proibido('Você não tem permissão para iniciar conversas por este número.');
    if (conexao.status !== 'conectado') throw conflito('conexao_desconectada', 'O número está desconectado.');

    const existente = talvez(
      await deps.supabase
        .from('conversas')
        .select('id, responsavel_id, conexao_id')
        .eq('lead_id', lead.id)
        .eq('conexao_id', conexao.id)
        .eq('conta_id', membro.contaId)
        .maybeSingle(),
    );
    if (existente) {
      if (!podeVerConversa(acesso, existente)) {
        throw conflito('conversa_de_outro', 'Este lead já conversa por este número com outra pessoa.');
      }
      res.json({ conversaId: existente.id, criada: false });
      return;
    }
    const conversaId = ok(
      await deps.supabase.rpc('iniciar_conversa', {
        p_conta_id: membro.contaId,
        p_lead_id: lead.id,
        p_conexao_id: conexao.id,
        p_usuario_id: membro.usuarioId,
      }),
    );
    // Corrida: outra requisição criou a conversa entre a consulta e o RPC. Quem criou é o responsável.
    const criada = ok(
      await deps.supabase
        .from('conversas')
        .select('responsavel_id, conexao_id')
        .eq('id', conversaId)
        .eq('conta_id', membro.contaId)
        .single(),
    );
    if (!podeVerConversa(acesso, criada)) {
      throw conflito('conversa_de_outro', 'Este lead já conversa por este número com outra pessoa.');
    }
    res.status(201).json({ conversaId, criada: true });
  });

  /** Busca a foto de perfil de novo, pela conexão da conversa mais recente do lead entre as que o membro vê. */
  r.post('/leads/:id/foto/atualizar', async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const acesso = await carregarAcesso(deps, membro);
    const conexao = await conexaoMaisRecenteDoLead(deps, acesso, membro.contaId, lead.id);
    const fotoPath = await atualizarFotoLeadUnica(deps, conexao, lead);
    res.json({ fotoPath });
  });

  r.post('/leads/:id/tags', async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const corpo = validar(corpoTag, req.body);
    let tag;
    if ('tagId' in corpo) {
      tag = talvez(
        await deps.supabase.from('tags').select('*').eq('id', corpo.tagId).eq('conta_id', membro.contaId).maybeSingle(),
      );
      if (!tag) throw naoEncontrado('Tag não encontrada.');
    } else {
      tag = await criarOuAcharTag(deps, membro.contaId, corpo.nome, corpo.cor);
    }
    ok(
      await deps.supabase
        .from('lead_tags')
        .upsert(
          { conta_id: membro.contaId, lead_id: lead.id, tag_id: tag.id },
          { onConflict: 'lead_id,tag_id', ignoreDuplicates: true },
        ),
    );
    res.status(201).json(tag);
  });

  r.delete('/leads/:id/tags/:tagId', async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    ok(
      await deps.supabase
        .from('lead_tags')
        .delete()
        .eq('lead_id', lead.id)
        .eq('tag_id', idDe(req, 'tagId'))
        .eq('conta_id', membro.contaId),
    );
    res.status(204).end();
  });

  return r;
}
