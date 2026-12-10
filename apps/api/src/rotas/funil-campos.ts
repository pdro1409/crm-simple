import { Router } from 'express';
import { z } from 'zod';
import { exigir, membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Atualizacao } from '../db/cliente.js';
import { conflito, invalido, naoEncontrado } from '../erros.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';

/** Campos adicionais por funil (docs/plano-card-negocio.md, seção 3). Tipo não muda depois de criado. */

export const TIPOS_CAMPO = ['texto', 'numero', 'data', 'lista', 'sim_nao'] as const;
const MAX_CAMPOS = 200;

/** Opções de lista: 1–50, cada uma aparada com 1–60 caracteres, sem repetir (mesma regra do check do banco). */
const opcoes = z
  .array(texto(60))
  .min(1)
  .max(50)
  .refine((o) => new Set(o).size === o.length, 'opções repetidas');

const corpoCriar = z.object({ nome: texto(60), tipo: z.enum(TIPOS_CAMPO), opcoes: opcoes.optional() }).strict();
const corpoEditar = z
  .object({ nome: texto(60).optional(), opcoes: opcoes.optional(), tipo: z.enum(TIPOS_CAMPO).optional() })
  .strict()
  .refine((c) => c.nome !== undefined || c.opcoes !== undefined || c.tipo !== undefined, 'Nenhum campo para alterar.');
const corpoOrdem = z.object({ ids: z.array(esquemaUuid).min(1).max(MAX_CAMPOS) }).strict();

const nomeRepetido = () => conflito('nome_repetido', 'Já existe um campo com esse nome neste funil.');
const semOpcoes = () => invalido('opcoes_invalidas', 'Campo do tipo lista precisa de opções.');
const opcoesSoEmLista = () => invalido('opcoes_invalidas', 'Só campo do tipo lista tem opções.');

export function rotasFunilCampos(deps: Deps): Router {
  const r = Router();
  const gerenciar = exigir('funis.gerenciar');

  async function funilDaConta(contaId: string, id: string) {
    const f = talvez(await deps.supabase.from('funis').select('id').eq('id', id).eq('conta_id', contaId).maybeSingle());
    if (!f) throw naoEncontrado('Funil não encontrado.');
    return f;
  }

  async function campoDaConta(contaId: string, id: string) {
    const c = talvez(
      await deps.supabase.from('funil_campos').select('*').eq('id', id).eq('conta_id', contaId).maybeSingle(),
    );
    if (!c) throw naoEncontrado('Campo não encontrado.');
    return c;
  }

  async function camposDoFunil(contaId: string, funilId: string) {
    return ok(
      await deps.supabase
        .from('funil_campos')
        .select('*')
        .eq('conta_id', contaId)
        .eq('funil_id', funilId)
        .order('posicao', { ascending: true })
        .order('criado_em', { ascending: true }),
    );
  }

  /** Vai para o fim do funil. */
  r.post('/funis/:id/campos', gerenciar, async (req, res) => {
    const membro = membroDe(res);
    const funil = await funilDaConta(membro.contaId, idDe(req));
    const corpo = validar(corpoCriar, req.body);
    if (corpo.tipo === 'lista' && !corpo.opcoes) throw semOpcoes();
    if (corpo.tipo !== 'lista' && corpo.opcoes) throw opcoesSoEmLista();
    const atuais = await camposDoFunil(membro.contaId, funil.id);
    if (atuais.length >= MAX_CAMPOS) throw invalido('limite_campos', `O funil pode ter no máximo ${MAX_CAMPOS} campos.`);
    const posicao = atuais.reduce((m, c) => Math.max(m, c.posicao), 0) + 1;
    const ins = await deps.supabase
      .from('funil_campos')
      .insert({
        conta_id: membro.contaId,
        funil_id: funil.id,
        nome: corpo.nome,
        tipo: corpo.tipo,
        opcoes: corpo.opcoes ?? null,
        posicao,
      })
      .select('*')
      .single();
    if (ins.error?.code === '23505') throw nomeRepetido();
    // Funil excluído entre a conferência e o insert.
    if (ins.error?.code === '23503') throw naoEncontrado('Funil não encontrado.');
    res.status(201).json(ok(ins));
  });

  /** `ids` = exatamente os campos do funil, na ordem nova. Devolve a lista ordenada. */
  r.put('/funis/:id/campos/ordem', gerenciar, async (req, res) => {
    const membro = membroDe(res);
    const funil = await funilDaConta(membro.contaId, idDe(req));
    const { ids } = validar(corpoOrdem, req.body);
    const atuais = await camposDoFunil(membro.contaId, funil.id);
    const conjunto = new Set(ids);
    if (
      conjunto.size !== ids.length ||
      ids.length !== atuais.length ||
      atuais.some((c) => !conjunto.has(c.id))
    ) {
      throw invalido('ordem_invalida', 'A ordem precisa conter exatamente os campos do funil.');
    }
    await Promise.all(
      ids.map(async (id, i) => {
        ok(
          await deps.supabase
            .from('funil_campos')
            .update({ posicao: i + 1 })
            .eq('id', id)
            .eq('conta_id', membro.contaId)
            .eq('funil_id', funil.id),
        );
      }),
    );
    res.json(await camposDoFunil(membro.contaId, funil.id));
  });

  /** Tipo imutável. Tirar opção da lista não apaga valores já gravados. */
  r.patch('/funil-campos/:id', gerenciar, async (req, res) => {
    const membro = membroDe(res);
    const campo = await campoDaConta(membro.contaId, idDe(req));
    const corpo = validar(corpoEditar, req.body);
    if (corpo.tipo !== undefined && corpo.tipo !== campo.tipo) {
      throw invalido('tipo_imutavel', 'O tipo do campo não muda depois de criado.');
    }
    if (corpo.opcoes && campo.tipo !== 'lista') throw opcoesSoEmLista();
    const mudancas: Atualizacao<'funil_campos'> = {};
    if (corpo.nome !== undefined) mudancas.nome = corpo.nome;
    if (corpo.opcoes !== undefined) mudancas.opcoes = corpo.opcoes;
    if (Object.keys(mudancas).length === 0) {
      res.json(campo);
      return;
    }
    const r1 = await deps.supabase
      .from('funil_campos')
      .update(mudancas)
      .eq('id', campo.id)
      .eq('conta_id', membro.contaId)
      .select('*');
    if (r1.error?.code === '23505') throw nomeRepetido();
    const linhas = ok(r1);
    if (!linhas[0]) throw naoEncontrado('Campo não encontrado.');
    res.json(linhas[0]);
  });

  /** Apaga o campo e os valores dele em todos os negócios (cascade). */
  r.delete('/funil-campos/:id', gerenciar, async (req, res) => {
    const membro = membroDe(res);
    const campo = await campoDaConta(membro.contaId, idDe(req));
    ok(await deps.supabase.from('funil_campos').delete().eq('id', campo.id).eq('conta_id', membro.contaId));
    res.status(204).end();
  });

  return r;
}
