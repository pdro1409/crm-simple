import { Router } from 'express';
import { z } from 'zod';
import { leadVisivel } from '../acesso.js';
import { membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez } from '../db/cliente.js';
import { naoEncontrado } from '../erros.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';
import { CORES, criarOuAcharTag } from './tags.js';

const corpoNome = z.object({ nome: z.string().trim().max(120).nullable() });
const corpoMover = z.object({ etapaId: esquemaUuid });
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
