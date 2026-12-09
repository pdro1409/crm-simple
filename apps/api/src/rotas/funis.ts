import { Router, type Request } from 'express';
import { z } from 'zod';
import { exigir, membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Atualizacao } from '../db/cliente.js';
import { conflito, invalido, naoEncontrado } from '../erros.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';

const tipoEtapa = z.enum(['normal', 'ganho', 'perdido']);
const corpoFunil = z.object({ nome: texto(80) });
const corpoEtapa = z.object({ nome: texto(60), tipo: tipoEtapa.default('normal') });
const corpoEditarEtapa = z.object({ nome: texto(60).optional(), tipo: tipoEtapa.optional() });
const corpoOrdem = z.object({ etapaIds: z.array(esquemaUuid).min(1).max(200) });

export function rotasFunis(deps: Deps): Router {
  const r = Router();
  r.use(['/funis', '/etapas'], exigir('funis.gerenciar'));

  async function funilDaConta(contaId: string, req: Request) {
    const f = talvez(
      await deps.supabase.from('funis').select('*').eq('id', idDe(req)).eq('conta_id', contaId).maybeSingle(),
    );
    if (!f) throw naoEncontrado('Funil não encontrado.');
    return f;
  }

  async function etapaDaConta(contaId: string, req: Request) {
    const e = talvez(
      await deps.supabase.from('etapas').select('*').eq('id', idDe(req)).eq('conta_id', contaId).maybeSingle(),
    );
    if (!e) throw naoEncontrado('Etapa não encontrada.');
    return e;
  }

  async function funilCompleto(funilId: string, contaId: string) {
    return ok(
      await deps.supabase
        .from('funis')
        .select('*, etapas(*)')
        .eq('id', funilId)
        .eq('conta_id', contaId)
        .order('posicao', { referencedTable: 'etapas', ascending: true })
        .single(),
    );
  }

  r.post('/funis', async (req, res) => {
    const membro = membroDe(res);
    const { nome } = validar(corpoFunil, req.body);
    const funilId = ok(await deps.supabase.rpc('criar_funil', { p_conta_id: membro.contaId, p_nome: nome }));
    res.status(201).json(await funilCompleto(funilId, membro.contaId));
  });

  r.patch('/funis/:id', async (req, res) => {
    const membro = membroDe(res);
    const funil = await funilDaConta(membro.contaId, req);
    const { nome } = validar(corpoFunil, req.body);
    const atualizado = ok(
      await deps.supabase
        .from('funis')
        .update({ nome })
        .eq('id', funil.id)
        .eq('conta_id', membro.contaId)
        .select('*')
        .single(),
    );
    res.json(atualizado);
  });

  r.delete('/funis/:id', async (req, res) => {
    const membro = membroDe(res);
    const funil = await funilDaConta(membro.contaId, req);
    const conexoes = ok(
      await deps.supabase
        .from('conexoes')
        .select('id')
        .eq('conta_id', membro.contaId)
        .eq('funil_entrada_id', funil.id)
        .limit(1),
    );
    if (conexoes.length > 0) {
      throw conflito('funil_de_entrada', 'Este funil é o funil de entrada de uma conexão e não pode ser excluído.');
    }
    const { count, error } = await deps.supabase
      .from('leads')
      .select('id', { count: 'exact', head: true })
      .eq('conta_id', membro.contaId)
      .eq('funil_id', funil.id);
    if (error) ok({ data: null, error });
    if ((count ?? 0) > 0) {
      throw conflito('funil_com_leads', 'O funil tem leads. Mova os leads antes de excluir o funil.');
    }
    ok(await deps.supabase.from('funis').delete().eq('id', funil.id).eq('conta_id', membro.contaId), {
      '23503': 'O funil tem leads. Mova os leads antes de excluir o funil.',
    });
    res.status(204).end();
  });

  r.post('/funis/:id/etapas', async (req, res) => {
    const membro = membroDe(res);
    const funil = await funilDaConta(membro.contaId, req);
    const corpo = validar(corpoEtapa, req.body);
    const ultima = ok(
      await deps.supabase
        .from('etapas')
        .select('posicao')
        .eq('funil_id', funil.id)
        .eq('conta_id', membro.contaId)
        .order('posicao', { ascending: false })
        .limit(1),
    );
    const posicao = (ultima[0]?.posicao ?? 0) + 1;
    const etapa = ok(
      await deps.supabase
        .from('etapas')
        .insert({ conta_id: membro.contaId, funil_id: funil.id, nome: corpo.nome, tipo: corpo.tipo, posicao })
        .select('*')
        .single(),
      { '23505': 'Outra etapa foi criada ao mesmo tempo. Tente de novo.' },
    );
    res.status(201).json(etapa);
  });

  r.put('/funis/:id/etapas/ordem', async (req, res) => {
    const membro = membroDe(res);
    const funil = await funilDaConta(membro.contaId, req);
    const { etapaIds } = validar(corpoOrdem, req.body);
    ok(await deps.supabase.rpc('reordenar_etapas', { p_conta_id: membro.contaId, p_funil_id: funil.id, p_ids: etapaIds }));
    res.json(await funilCompleto(funil.id, membro.contaId));
  });

  r.patch('/etapas/:id', async (req, res) => {
    const membro = membroDe(res);
    const etapa = await etapaDaConta(membro.contaId, req);
    const corpo = validar(corpoEditarEtapa, req.body);
    const mudancas: Atualizacao<'etapas'> = {};
    if (corpo.nome !== undefined) mudancas.nome = corpo.nome;
    // A trava de 'primeira etapa normal' é do banco (trigger diferido → 23514 → 409).
    if (corpo.tipo !== undefined && corpo.tipo !== etapa.tipo) mudancas.tipo = corpo.tipo;
    if (Object.keys(mudancas).length === 0) {
      res.json(etapa);
      return;
    }
    const atualizada = ok(
      await deps.supabase
        .from('etapas')
        .update(mudancas)
        .eq('id', etapa.id)
        .eq('conta_id', membro.contaId)
        .select('*')
        .single(),
    );
    res.json(atualizada);
  });

  r.delete('/etapas/:id', async (req, res) => {
    const membro = membroDe(res);
    const etapa = await etapaDaConta(membro.contaId, req);
    const bruto = req.query.moverPara;
    let moverPara: string | null = null;
    if (bruto !== undefined && bruto !== '') {
      const v = esquemaUuid.safeParse(bruto);
      if (!v.success) throw invalido('etapa_invalida', 'Escolha uma etapa válida para mover os leads.');
      moverPara = v.data;
    }
    ok(
      await deps.supabase.rpc('excluir_etapa', {
        p_conta_id: membro.contaId,
        p_etapa_id: etapa.id,
        // A função aceita null; o tipo gerado não sabe disso.
        p_mover_para: moverPara as string,
        p_usuario_id: membro.usuarioId,
      }),
    );
    res.status(204).end();
  });

  return r;
}
