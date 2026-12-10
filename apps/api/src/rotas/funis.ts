import { Router, type Request } from 'express';
import { z } from 'zod';
import { exigir, membroDe, type Membro } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Atualizacao } from '../db/cliente.js';
import type { TablesInsert } from '../db/tipos.js';
import { corEtapa, corPadraoEtapa } from '../cores-etapa.js';
import { conflito, invalido, naoEncontrado, proibido } from '../erros.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';

const tipoEtapa = z.enum(['normal', 'ganho', 'perdido']);
const corpoFunil = z.object({ nome: texto(80) });
/** Descrição: texto aparado até 200; vazio ou null limpa. */
const descricaoFunil = z
  .string()
  .trim()
  .max(200)
  .nullable()
  .transform((v) => (v ? v : null));
const corpoEditarFunil = z.object({
  nome: texto(80).optional(),
  descricao: descricaoFunil.optional(),
  grupoId: esquemaUuid.nullable().optional(),
});
const corpoEtapa = z.object({ nome: texto(60), tipo: tipoEtapa.default('normal'), cor: corEtapa.optional() });
const corpoEditarEtapa = z.object({ nome: texto(60).optional(), tipo: tipoEtapa.optional(), cor: corEtapa.optional() });
const corpoOrdem = z.object({ etapaIds: z.array(esquemaUuid).min(1).max(200) });
const corpoOrdemFunis = z.object({ funilIds: z.array(esquemaUuid).min(1).max(500) });
const corpoGrupo = z.object({ nome: texto(60) });
const corpoOrdemGrupos = z.object({ grupoIds: z.array(esquemaUuid).min(1).max(500) });
const corpoMembroFunil = z.object({ usuarioId: esquemaUuid });

interface RespostaDb {
  data: unknown;
  error: { code?: string; message?: string } | null;
}

const grupoInvalido = () => invalido('grupo_invalido', 'Grupo não encontrado nesta conta.');

/** Como `ok`; nome de grupo repetido na conta → 409 grupo_duplicado. */
function semGrupoDuplicado<R extends RespostaDb>(r: R): NonNullable<R['data']> {
  if (r.error?.code === '23505') throw conflito('grupo_duplicado', 'Já existe um grupo com esse nome.');
  return ok(r);
}

/** Como `ok`; grupo apagado entre a conferência e a gravação (FK) → 422 grupo_invalido. */
function semGrupoInvalido<R extends RespostaDb>(r: R): NonNullable<R['data']> {
  if (r.error?.code === '23503') throw grupoInvalido();
  return ok(r);
}

export function rotasFunis(deps: Deps): Router {
  const r = Router();
  r.use(['/funis', '/etapas', '/funil-grupos'], exigir('funis.gerenciar'));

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

  /** Grupo informado no corpo: de outra conta ou inexistente → 422. */
  async function conferirGrupo(contaId: string, grupoId: string): Promise<void> {
    const g = talvez(
      await deps.supabase.from('funil_grupos').select('id').eq('id', grupoId).eq('conta_id', contaId).maybeSingle(),
    );
    if (!g) throw grupoInvalido();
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

  // Ordem dos funis na barra de pipelines: funilIds precisa ter exatamente os funis da conta.
  r.put('/funis/ordem', async (req, res) => {
    const membro = membroDe(res);
    const { funilIds } = validar(corpoOrdemFunis, req.body);
    ok(await deps.supabase.rpc('reordenar_funis', { p_conta_id: membro.contaId, p_ids: funilIds }), {
      '22023': 'A ordem precisa conter exatamente os funis da conta.',
    });
    res.json(
      ok(
        await deps.supabase
          .from('funis')
          .select('*')
          .eq('conta_id', membro.contaId)
          .order('posicao', { ascending: true })
          .order('criado_em', { ascending: true }),
      ),
    );
  });

  r.patch('/funis/:id', async (req, res) => {
    const membro = membroDe(res);
    const funil = await funilDaConta(membro.contaId, req);
    const corpo = validar(corpoEditarFunil, req.body);
    const mudancas: Atualizacao<'funis'> = {};
    if (corpo.nome !== undefined) mudancas.nome = corpo.nome;
    if (corpo.descricao !== undefined) mudancas.descricao = corpo.descricao;
    if (corpo.grupoId !== undefined) {
      if (corpo.grupoId) await conferirGrupo(membro.contaId, corpo.grupoId);
      mudancas.grupo_id = corpo.grupoId;
    }
    if (Object.keys(mudancas).length === 0) {
      res.json(funil);
      return;
    }
    const atualizado = semGrupoInvalido(
      await deps.supabase
        .from('funis')
        .update(mudancas)
        .eq('id', funil.id)
        .eq('conta_id', membro.contaId)
        .select('*')
        .single(),
    );
    res.json(atualizado);
  });

  // Cópia com as mesmas etapas (nome, tipo, cor, posição), mesmo grupo e descrição, sem negócios; vai para o fim.
  r.post('/funis/:id/duplicar', async (req, res) => {
    const membro = membroDe(res);
    const funil = await funilDaConta(membro.contaId, req);
    const { nome } = validar(corpoFunil, req.body);
    const funilId = ok(
      await deps.supabase.rpc('duplicar_funil', { p_conta_id: membro.contaId, p_funil_id: funil.id, p_nome: nome }),
    );
    res.status(201).json(await funilCompleto(funilId, membro.contaId));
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
      .from('negocios')
      .select('id', { count: 'exact', head: true })
      .eq('conta_id', membro.contaId)
      .eq('funil_id', funil.id);
    if (error) ok({ data: null, error });
    if ((count ?? 0) > 0) {
      throw conflito('funil_com_leads', 'O funil tem negócios. Mova os negócios antes de excluir o funil.');
    }
    ok(await deps.supabase.from('funis').delete().eq('id', funil.id).eq('conta_id', membro.contaId), {
      '23503': 'O funil tem negócios. Mova os negócios antes de excluir o funil.',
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
    // Sem cor: a próxima da rotação pelo índice da etapa nova (as posições são 1..n), ou verde/vermelho pelo tipo.
    const cor = corpo.cor ?? corPadraoEtapa(corpo.tipo, posicao - 1);
    const etapa = ok(
      await deps.supabase
        .from('etapas')
        .insert({ conta_id: membro.contaId, funil_id: funil.id, nome: corpo.nome, tipo: corpo.tipo, cor, posicao })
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
    if (corpo.tipo !== undefined && corpo.tipo !== etapa.tipo) {
      mudancas.tipo = corpo.tipo;
      // Mudar o tipo sem escolher cor leva a cor padrão do tipo novo (ganho verde, perdido vermelho,
      // normal pela rotação na posição atual), como era quando a cor vinha do tipo.
      mudancas.cor = corPadraoEtapa(corpo.tipo, etapa.posicao - 1);
    }
    if (corpo.cor !== undefined) mudancas.cor = corpo.cor;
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

  /**
   * Só o Administrador inclui ou tira a si mesmo de um funil: quem tem funis.gerenciar sem acesso total não amplia
   * (nem mexe) no próprio alcance.
   */
  function conferirProprioVinculo(membro: Membro, usuarioId: string) {
    if (usuarioId === membro.usuarioId && !membro.acessoTotal) {
      throw proibido('Só o Administrador muda os funis em que você está.');
    }
  }

  // Pessoas neste funil (cargos com alcance "só os funis em que a pessoa está"). A lista o front lê pela RLS.
  r.post('/funis/:id/membros', async (req, res) => {
    const membro = membroDe(res);
    const funil = await funilDaConta(membro.contaId, req);
    const { usuarioId } = validar(corpoMembroFunil, req.body);
    conferirProprioVinculo(membro, usuarioId);
    const pessoa = talvez(
      await deps.supabase
        .from('membros')
        .select('usuario_id')
        .eq('conta_id', membro.contaId)
        .eq('usuario_id', usuarioId)
        .maybeSingle(),
    );
    if (!pessoa) throw invalido('membro_invalido', 'Usuário não encontrado nesta conta.');
    ok(
      await deps.supabase
        .from('funil_membros')
        .upsert(
          { conta_id: membro.contaId, funil_id: funil.id, usuario_id: pessoa.usuario_id },
          { onConflict: 'funil_id,usuario_id', ignoreDuplicates: true },
        ),
      { '23503': 'Usuário ou funil não encontrado nesta conta.' },
    );
    res.status(201).json({ funilId: funil.id, usuarioId: pessoa.usuario_id });
  });

  r.delete('/funis/:id/membros/:usuarioId', async (req, res) => {
    const membro = membroDe(res);
    const funil = await funilDaConta(membro.contaId, req);
    conferirProprioVinculo(membro, idDe(req, 'usuarioId'));
    ok(
      await deps.supabase
        .from('funil_membros')
        .delete()
        .eq('funil_id', funil.id)
        .eq('usuario_id', idDe(req, 'usuarioId'))
        .eq('conta_id', membro.contaId),
    );
    res.status(204).end();
  });

  // Grupos da barra de pipelines. Os funis do grupo apagado voltam para "Sem grupo" (FK on delete set null).
  r.post('/funil-grupos', async (req, res) => {
    const membro = membroDe(res);
    const { nome } = validar(corpoGrupo, req.body);
    // Sem posicao: o trigger funil_grupos_posicao_padrao põe no fim da conta sob a trava da linha da conta (sem
    // corrida entre dois POSTs). O tipo gerado exige posicao porque a coluna é not null sem default; o cast só
    // omite esse campo.
    const novo: Omit<TablesInsert<'funil_grupos'>, 'posicao'> = { conta_id: membro.contaId, nome };
    const grupo = semGrupoDuplicado(
      await deps.supabase
        .from('funil_grupos')
        .insert(novo as TablesInsert<'funil_grupos'>)
        .select('*')
        .single(),
    );
    res.status(201).json(grupo);
  });

  r.put('/funil-grupos/ordem', async (req, res) => {
    const membro = membroDe(res);
    const { grupoIds } = validar(corpoOrdemGrupos, req.body);
    ok(await deps.supabase.rpc('reordenar_funil_grupos', { p_conta_id: membro.contaId, p_ids: grupoIds }), {
      '22023': 'A ordem precisa conter exatamente os grupos da conta.',
    });
    res.json(
      ok(
        await deps.supabase
          .from('funil_grupos')
          .select('*')
          .eq('conta_id', membro.contaId)
          .order('posicao', { ascending: true })
          .order('criado_em', { ascending: true }),
      ),
    );
  });

  r.patch('/funil-grupos/:id', async (req, res) => {
    const membro = membroDe(res);
    const { nome } = validar(corpoGrupo, req.body);
    const linhas = semGrupoDuplicado(
      await deps.supabase
        .from('funil_grupos')
        .update({ nome })
        .eq('id', idDe(req))
        .eq('conta_id', membro.contaId)
        .select('*'),
    );
    if (!linhas[0]) throw naoEncontrado('Grupo não encontrado.');
    res.json(linhas[0]);
  });

  r.delete('/funil-grupos/:id', async (req, res) => {
    const membro = membroDe(res);
    const linhas = ok(
      await deps.supabase
        .from('funil_grupos')
        .delete()
        .eq('id', idDe(req))
        .eq('conta_id', membro.contaId)
        .select('id'),
    );
    if (!linhas[0]) throw naoEncontrado('Grupo não encontrado.');
    res.status(204).end();
  });

  return r;
}
