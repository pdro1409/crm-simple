import { Router } from 'express';
import { z } from 'zod';
import { exigir, membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, type Atualizacao, type Linha } from '../db/cliente.js';
import { naoEncontrado } from '../erros.js';
import { idDe, texto, validar } from '../validacao.js';
import { escaparLike } from './contas.js';

export const CORES = ['cinza', 'vermelho', 'laranja', 'amarelo', 'verde', 'azul', 'roxo', 'rosa'] as const;

const corpoCriar = z.object({ nome: texto(40), cor: z.enum(CORES) });
const corpoEditar = z.object({ nome: texto(40).optional(), cor: z.enum(CORES).optional() });

const DUPLICADA = { '23505': 'Já existe uma tag com esse nome.' };

/** Cria a tag; se já existe uma com o mesmo nome (sem diferenciar maiúsculas), devolve a existente. */
export async function criarOuAcharTag(
  deps: Deps,
  contaId: string,
  nome: string,
  cor: (typeof CORES)[number],
): Promise<Linha<'tags'>> {
  const r = await deps.supabase.from('tags').insert({ conta_id: contaId, nome, cor }).select('*').single();
  if (r.error?.code === '23505') {
    const existente = ok(
      await deps.supabase.from('tags').select('*').eq('conta_id', contaId).ilike('nome', escaparLike(nome)).limit(1),
    );
    if (existente[0]) return existente[0];
  }
  return ok(r, DUPLICADA);
}

export function rotasTags(deps: Deps): Router {
  const r = Router();

  // Criar tag também na hora de marcar um lead (leads.editar).
  r.post('/tags', exigir('tags.gerenciar', 'leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoCriar, req.body);
    const tag = ok(
      await deps.supabase
        .from('tags')
        .insert({ conta_id: membro.contaId, nome: corpo.nome, cor: corpo.cor })
        .select('*')
        .single(),
      DUPLICADA,
    );
    res.status(201).json(tag);
  });

  r.patch('/tags/:id', exigir('tags.gerenciar'), async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoEditar, req.body);
    const mudancas: Atualizacao<'tags'> = {};
    if (corpo.nome !== undefined) mudancas.nome = corpo.nome;
    if (corpo.cor !== undefined) mudancas.cor = corpo.cor;
    const consulta = deps.supabase.from('tags');
    const linhas = ok(
      await (Object.keys(mudancas).length === 0 ? consulta.select('*') : consulta.update(mudancas).select('*'))
        .eq('id', idDe(req))
        .eq('conta_id', membro.contaId),
      DUPLICADA,
    );
    if (!linhas[0]) throw naoEncontrado('Tag não encontrada.');
    res.json(linhas[0]);
  });

  r.delete('/tags/:id', exigir('tags.gerenciar'), async (req, res) => {
    const membro = membroDe(res);
    const linhas = ok(
      await deps.supabase.from('tags').delete().eq('id', idDe(req)).eq('conta_id', membro.contaId).select('id'),
    );
    if (!linhas[0]) throw naoEncontrado('Tag não encontrada.');
    res.status(204).end();
  });

  return r;
}
