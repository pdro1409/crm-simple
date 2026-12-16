import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { conversaVisivel, conversasVisiveisDoLead, leadVisivel } from '../acesso.js';
import { exigir, membroDe } from '../auth.js';
import {
  REENTRADAS,
  TIPOS_GATILHO,
  esquemaSaida,
  tipoGatilhoDe,
  validarPublicacao,
  validarRascunho,
  type Grafo,
  type TipoGatilho,
} from '../automacoes/grafo.js';
import { conferirReferencias } from '../automacoes/referencias.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Atualizacao, type Linha } from '../db/cliente.js';
import type { Json } from '../db/tipos.js';
import { ErroApi, conflito, invalido, naoEncontrado } from '../erros.js';
import { extensaoPara, mimeAceito, subirMidia } from '../midia.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';
import { LIMITE_UPLOAD, MIMES_IMAGEM, nomeOriginal } from './conversas.js';

const corpoCriar = z.object({
  nome: texto(120),
  gatilho: z.looseObject({ tipo: z.enum(TIPOS_GATILHO) }),
  grupoId: esquemaUuid.nullable().optional(),
});

/** `atualizado_em` do rascunho como o editor recebeu (string ISO com fuso; mandar de volta sem reformatar). */
const esquemaInstante = z.iso.datetime({ offset: true });

const corpoEditar = z.object({
  nome: texto(120).optional(),
  grafo: z.unknown().optional(),
  reentrada: z.enum(REENTRADAS).optional(),
  saida: esquemaSaida.optional(),
  grupoId: esquemaUuid.nullable().optional(),
  baseAtualizadoEm: esquemaInstante.optional(),
  forcar: z.boolean().optional(),
});

const corpoPublicar = z.object({ baseAtualizadoEm: esquemaInstante.optional() });

const corpoGrupo = z.object({ nome: texto(60) });

const corpoMidia = z.object({ tipo: z.enum(['imagem', 'documento']) });
const corpoDisparar = z.object({ conversaId: esquemaUuid.optional() });

const hora = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const corpoHorario = z.object({
  faixas: z
    .array(
      z.object({
        diaSemana: z.number().int().min(0).max(6),
        inicio: z.string().regex(hora, 'use HH:MM'),
        fim: z.string().regex(/^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/, 'use HH:MM'),
      }),
    )
    .max(100),
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_UPLOAD, files: 1 } });

const MSG_AUTOMACAO = { P0002: 'Automação não encontrada.' };

/** Resposta de salvar_rascunho_automacao. */
interface ResultadoSalvar {
  conflito: boolean;
  rascunho: Linha<'automacao_rascunhos'>;
}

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

/** Colunas da execução que o front pode ler (as mesmas do grant por coluna; sem o lease do worker). */
const COLUNAS_EXECUCAO =
  'id, conta_id, automacao_id, versao_id, lead_id, conversa_id, conexao_id, evento_id, disparado_por, status, ' +
  'no_atual, proximo_em, esperando, etapa_referencia, tentativas, ultimo_erro, pausada, motivo_fim, iniciado_em, ' +
  'finalizado_em, atualizado_em';

export function rotasAutomacoes(deps: Deps): Router {
  const r = Router();
  const editar = exigir('automacoes.editar');

  async function automacaoDaConta(contaId: string, id: string): Promise<Linha<'automacoes'>> {
    const a = talvez(
      await deps.supabase
        .from('automacoes')
        .select('*')
        .eq('id', id)
        .eq('conta_id', contaId)
        .is('excluido_em', null)
        .maybeSingle(),
    );
    if (!a) throw naoEncontrado('Automação não encontrada.');
    return a;
  }

  /** Grupo informado no corpo: de outra conta ou inexistente → 422. */
  async function conferirGrupo(contaId: string, grupoId: string): Promise<void> {
    const g = talvez(
      await deps.supabase.from('automacao_grupos').select('id').eq('id', grupoId).eq('conta_id', contaId).maybeSingle(),
    );
    if (!g) throw grupoInvalido();
  }

  /** 409 rascunho_alterado com quem salvou por último e quando (para "Fulano alterou este fluxo agora"). */
  async function erroRascunhoAlterado(contaId: string, rascunho: Linha<'automacao_rascunhos'>): Promise<ErroApi> {
    let atualizadoPor: { usuarioId: string; nome: string | null } | null = null;
    if (rascunho.atualizado_por) {
      const m = talvez(
        await deps.supabase
          .from('membros')
          .select('nome')
          .eq('conta_id', contaId)
          .eq('usuario_id', rascunho.atualizado_por)
          .maybeSingle(),
      );
      atualizadoPor = { usuarioId: rascunho.atualizado_por, nome: m?.nome ?? null };
    }
    return new ErroApi(409, 'rascunho_alterado', 'Este fluxo foi alterado por outra pessoa depois que você o abriu.', {
      extra: { atualizadoEm: rascunho.atualizado_em, atualizadoPor },
    });
  }

  async function rascunhoDe(contaId: string, automacaoId: string): Promise<Linha<'automacao_rascunhos'>> {
    const rasc = talvez(
      await deps.supabase
        .from('automacao_rascunhos')
        .select('*')
        .eq('automacao_id', automacaoId)
        .eq('conta_id', contaId)
        .maybeSingle(),
    );
    if (!rasc) throw naoEncontrado('Rascunho não encontrado.');
    return rasc;
  }

  r.post('/automacoes', editar, async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoCriar, req.body);
    const grafo: Grafo = {
      nos: [{ id: 'gatilho', tipo: 'gatilho', config: corpo.gatilho, posicao: { x: 0, y: 0 } }],
      arestas: [],
    };
    const forma = validarRascunho(grafo);
    if (!forma.grafo) throw invalido('grafo_invalido', forma.erros.map((e) => e.mensagem).join(' '));
    if (corpo.grupoId) await conferirGrupo(membro.contaId, corpo.grupoId);

    const automacao = semGrupoInvalido(
      await deps.supabase
        .from('automacoes')
        .insert({ conta_id: membro.contaId, nome: corpo.nome, grupo_id: corpo.grupoId ?? null })
        .select('*')
        .single(),
    );
    const rasc = await deps.supabase
      .from('automacao_rascunhos')
      .insert({
        automacao_id: automacao.id,
        conta_id: membro.contaId,
        grafo: grafo as unknown as NonNullable<Json>,
        gatilho_tipo: corpo.gatilho.tipo,
        atualizado_por: membro.usuarioId,
      })
      .select('*')
      .single();
    if (rasc.error) {
      await deps.supabase.from('automacoes').delete().eq('id', automacao.id).eq('conta_id', membro.contaId);
    }
    res.status(201).json({ ...automacao, rascunho: ok(rasc) });
  });

  r.post('/automacoes/midia', editar, upload.single('arquivo'), async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoMidia, req.body);
    const arquivo = req.file;
    if (!arquivo || arquivo.size === 0) throw invalido('arquivo_ausente', 'Envie um arquivo.');
    // Lista fechada (como no chat): fora dela vira application/octet-stream (.bin); extensão sempre do mime.
    const mime = mimeAceito(arquivo.mimetype);
    if (corpo.tipo === 'imagem' && !MIMES_IMAGEM.has(mime)) {
      throw invalido('formato_invalido', 'Formato de imagem não aceito. Use jpeg, png, webp ou gif.');
    }
    const caminho = `${membro.contaId}/automacoes/${randomUUID()}.${extensaoPara(mime)}`;
    await subirMidia(deps, caminho, arquivo.buffer, mime);
    res.status(201).json({ path: caminho, mime, nome: nomeOriginal(arquivo.originalname) });
  });

  // Salva o rascunho e/ou nome e grupo. Com baseAtualizadoEm, o rascunho só é gravado se não mudou desde
  // então (comparação atômica em salvar_rascunho_automacao); senão 409 rascunho_alterado, a não ser com forcar.
  r.patch('/automacoes/:id', editar, async (req, res) => {
    const membro = membroDe(res);
    const automacao = await automacaoDaConta(membro.contaId, idDe(req));
    const corpo = validar(corpoEditar, req.body);

    let grafo: Grafo | undefined;
    let gatilhoTipo: TipoGatilho | undefined;
    if (corpo.grafo !== undefined) {
      const forma = validarRascunho(corpo.grafo);
      if (!forma.grafo) {
        throw new ErroApi(422, 'grafo_invalido', 'O fluxo tem um formato inválido.', { extra: { erros: forma.erros } });
      }
      grafo = forma.grafo;
      gatilhoTipo = tipoGatilhoDe(forma.grafo) ?? undefined;
    }
    if (corpo.grupoId) await conferirGrupo(membro.contaId, corpo.grupoId);

    const mudaRascunho = grafo !== undefined || corpo.reentrada !== undefined || corpo.saida !== undefined;
    let rascunho: Linha<'automacao_rascunhos'>;
    if (mudaRascunho || corpo.baseAtualizadoEm !== undefined) {
      const r = ok(
        await deps.supabase.rpc('salvar_rascunho_automacao', {
          p_conta_id: membro.contaId,
          p_automacao_id: automacao.id,
          p_usuario_id: membro.usuarioId,
          ...(grafo !== undefined ? { p_grafo: grafo as unknown as NonNullable<Json> } : {}),
          ...(gatilhoTipo !== undefined ? { p_gatilho_tipo: gatilhoTipo } : {}),
          ...(corpo.reentrada !== undefined ? { p_reentrada: corpo.reentrada } : {}),
          ...(corpo.saida !== undefined ? { p_saida: corpo.saida as NonNullable<Json> } : {}),
          ...(corpo.baseAtualizadoEm !== undefined ? { p_base_atualizado_em: corpo.baseAtualizadoEm } : {}),
          p_forcar: corpo.forcar ?? false,
        }),
        MSG_AUTOMACAO,
      ) as unknown as ResultadoSalvar;
      if (r.conflito) throw await erroRascunhoAlterado(membro.contaId, r.rascunho);
      rascunho = r.rascunho;
    } else {
      rascunho = await rascunhoDe(membro.contaId, automacao.id);
    }

    const mudancas: Atualizacao<'automacoes'> = {};
    if (corpo.nome !== undefined) mudancas.nome = corpo.nome;
    if (corpo.grupoId !== undefined) mudancas.grupo_id = corpo.grupoId;
    let atual = automacao;
    if (Object.keys(mudancas).length > 0) {
      atual = semGrupoInvalido(
        await deps.supabase
          .from('automacoes')
          .update({ ...mudancas, atualizado_em: new Date().toISOString() })
          .eq('id', automacao.id)
          .eq('conta_id', membro.contaId)
          .select('*')
          .single(),
      );
    }
    res.json({ ...atual, rascunho, atualizadoEm: rascunho.atualizado_em });
  });

  r.post('/automacoes/:id/publicar', editar, async (req, res) => {
    const membro = membroDe(res);
    const automacao = await automacaoDaConta(membro.contaId, idDe(req));
    const corpo = validar(corpoPublicar, req.body);
    const rascunho = await rascunhoDe(membro.contaId, automacao.id);

    const v = validarPublicacao(rascunho.grafo, rascunho.saida);
    const erros = v.grafo ? await conferirReferencias(deps, membro.contaId, v.referencias) : v.erros;
    if (erros.length > 0 || !v.grafo || !v.gatilho) {
      throw new ErroApi(422, 'grafo_invalido', 'O fluxo tem problemas que impedem a publicação.', { extra: { erros } });
    }
    const { tipo, ...gatilhoConfig } = v.gatilho;
    // Base: a do editor, se veio; senão o rascunho que acabou de ser validado. O banco recusa se o rascunho
    // mudou desde ela (assim não publica nem sobrescreve um rascunho salvo por outra pessoa no meio).
    const pub = await deps.supabase.rpc('publicar_automacao', {
      p_conta_id: membro.contaId,
      p_automacao_id: automacao.id,
      p_grafo: v.grafo as unknown as NonNullable<Json>,
      p_gatilho_tipo: tipo,
      p_gatilho_config: gatilhoConfig as NonNullable<Json>,
      p_reentrada: rascunho.reentrada,
      p_saida: rascunho.saida,
      p_usuario_id: membro.usuarioId,
      p_base_atualizado_em: corpo.baseAtualizadoEm ?? rascunho.atualizado_em,
    });
    if (pub.error?.message === 'rascunho_alterado') {
      throw await erroRascunhoAlterado(membro.contaId, await rascunhoDe(membro.contaId, automacao.id));
    }
    const versaoId = ok(pub, MSG_AUTOMACAO);
    const versao = ok(
      await deps.supabase
        .from('automacao_versoes')
        .select('publicado_em')
        .eq('id', versaoId)
        .eq('conta_id', membro.contaId)
        .single(),
    );
    const atual = await automacaoDaConta(membro.contaId, automacao.id);
    // O rascunho como a publicação o deixou (grafo normalizado; atualizado_em = publicado_em). Montado do que foi
    // gravado, e não relido, para não entregar ao editor a base de um salvamento de outra pessoa logo depois.
    const rascunhoPublicado: Linha<'automacao_rascunhos'> = {
      ...rascunho,
      grafo: v.grafo as unknown as NonNullable<Json>,
      gatilho_tipo: tipo,
      atualizado_em: versao.publicado_em,
      atualizado_por: membro.usuarioId,
    };
    res.json({ ...atual, versaoId, rascunho: rascunhoPublicado, atualizadoEm: versao.publicado_em });
  });

  // Pausar e ativar mudam o fluxo e as execuções dele (tira/põe na fila do worker) numa transação só.
  r.post('/automacoes/:id/pausar', editar, async (req, res) => {
    const membro = membroDe(res);
    res.json(
      ok(await deps.supabase.rpc('pausar_automacao', { p_conta_id: membro.contaId, p_automacao_id: idDe(req) }), {
        ...MSG_AUTOMACAO,
        '55000': 'A automação ainda não foi publicada.',
      }),
    );
  });

  r.post('/automacoes/:id/ativar', editar, async (req, res) => {
    const membro = membroDe(res);
    res.json(
      ok(await deps.supabase.rpc('ativar_automacao', { p_conta_id: membro.contaId, p_automacao_id: idDe(req) }), {
        ...MSG_AUTOMACAO,
        '55000': 'Publique a automação antes de ativá-la.',
      }),
    );
  });

  r.post('/automacoes/:id/duplicar', editar, async (req, res) => {
    const membro = membroDe(res);
    const automacao = await automacaoDaConta(membro.contaId, idDe(req));
    const rascunho = await rascunhoDe(membro.contaId, automacao.id);
    const sufixo = ' (cópia)';
    const nome = `${automacao.nome.slice(0, 120 - sufixo.length)}${sufixo}`;
    const nova = ok(
      await deps.supabase
        .from('automacoes')
        .insert({ conta_id: membro.contaId, nome, grupo_id: automacao.grupo_id })
        .select('id')
        .single(),
    );
    const rasc = await deps.supabase.from('automacao_rascunhos').insert({
      automacao_id: nova.id,
      conta_id: membro.contaId,
      grafo: rascunho.grafo,
      gatilho_tipo: rascunho.gatilho_tipo,
      reentrada: rascunho.reentrada,
      saida: rascunho.saida,
      atualizado_por: membro.usuarioId,
    });
    if (rasc.error) {
      await deps.supabase.from('automacoes').delete().eq('id', nova.id).eq('conta_id', membro.contaId);
    }
    ok(rasc);
    res.status(201).json({ id: nova.id });
  });

  r.delete('/automacoes/:id', editar, async (req, res) => {
    const membro = membroDe(res);
    ok(
      await deps.supabase.rpc('excluir_automacao', { p_conta_id: membro.contaId, p_automacao_id: idDe(req) }),
      MSG_AUTOMACAO,
    );
    res.status(204).end();
  });

  /**
   * Decisão (frente acesso-por-funil): o fluxo disparado à mão não confere o alcance de funis do cargo. Quem dispara
   * escolhe o fluxo, não o destino; o nó "mover etapa" move ou cria negócio no funil que o editor do fluxo escolheu
   * (automacoes.editar), mesmo fora do alcance de quem disparou.
   */
  /**
   * Automações que dá para disparar à mão (ativas, com gatilho manual na versão publicada), para quem pode disparar.
   * Pela API porque a versão (`automacao_versoes`) só é visível pela RLS a quem tem `automacoes.ver`.
   */
  r.get('/automacoes/manuais', exigir('mensagens.enviar'), async (_req, res) => {
    const membro = membroDe(res);
    const linhas = ok(
      await deps.supabase
        .from('automacoes')
        .select('id, nome, versao:automacao_versoes!automacoes_versao_publicada_fk!inner(gatilho_tipo)')
        .eq('conta_id', membro.contaId)
        .eq('status', 'ativa')
        .is('excluido_em', null)
        .eq('versao.gatilho_tipo', 'manual')
        .order('nome'),
    );
    res.json(linhas.map(({ id, nome }) => ({ id, nome })));
  });

  r.post('/leads/:id/automacoes/:automacaoId/disparar', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const automacaoId = idDe(req, 'automacaoId');
    let { conversaId } = validar(corpoDisparar, req.body);
    if (conversaId) {
      const conversa = await conversaVisivel(deps, membro, conversaId);
      if (conversa.lead_id !== lead.id) throw invalido('conversa_invalida', 'A conversa não é deste lead.');
    } else if (!membro.acessoTotal) {
      // Sem conversa informada, o atendente dispara pela conversa mais recente que ele vê
      // (nunca por uma conversa de outro atendente).
      conversaId = (await conversasVisiveisDoLead(deps, membro, lead.id))[0]?.id;
    }
    const eventoId = ok(
      await deps.supabase.rpc('disparar_automacao', {
        p_conta_id: membro.contaId,
        p_automacao_id: automacaoId,
        p_lead_id: lead.id,
        ...(conversaId ? { p_conversa_id: conversaId } : {}),
        p_usuario_id: membro.usuarioId,
      }),
      MSG_AUTOMACAO,
    );
    res.status(202).json({ eventoId });
  });

  r.post('/automacao-execucoes/:id/parar', async (req, res) => {
    const membro = membroDe(res);
    const exec = talvez(
      await deps.supabase
        .from('automacao_execucoes')
        .select('id, lead_id')
        .eq('id', idDe(req))
        .eq('conta_id', membro.contaId)
        .maybeSingle(),
    );
    if (!exec) throw naoEncontrado('Execução não encontrada.');
    await leadVisivel(deps, membro, exec.lead_id).catch((e: unknown) => {
      throw e instanceof ErroApi && e.status === 404 ? naoEncontrado('Execução não encontrada.') : e;
    });
    const parou = ok(
      await deps.supabase.rpc('parar_execucao', {
        p_conta_id: membro.contaId,
        p_execucao_id: exec.id,
        p_motivo: `parada por ${membro.nome}`,
      }),
    );
    if (!parou) throw conflito('execucao_encerrada', 'A execução já terminou.');
    const atual = ok(
      await deps.supabase
        .from('automacao_execucoes')
        .select(COLUNAS_EXECUCAO)
        .eq('id', exec.id)
        .eq('conta_id', membro.contaId)
        .single(),
    );
    res.json(atual);
  });

  // Grupos (pastas da lista de automações). Exige automacoes.editar; o front lê pela RLS (automacoes.ver).
  r.post('/automacao-grupos', editar, async (req, res) => {
    const membro = membroDe(res);
    const { nome } = validar(corpoGrupo, req.body);
    const grupo = semGrupoDuplicado(
      await deps.supabase.from('automacao_grupos').insert({ conta_id: membro.contaId, nome }).select('*').single(),
    );
    res.status(201).json(grupo);
  });

  r.patch('/automacao-grupos/:id', editar, async (req, res) => {
    const membro = membroDe(res);
    const { nome } = validar(corpoGrupo, req.body);
    const linhas = semGrupoDuplicado(
      await deps.supabase
        .from('automacao_grupos')
        .update({ nome })
        .eq('id', idDe(req))
        .eq('conta_id', membro.contaId)
        .select('*'),
    );
    if (!linhas[0]) throw naoEncontrado('Grupo não encontrado.');
    res.json(linhas[0]);
  });

  // Os fluxos do grupo voltam para "Sem grupo" (FK on delete set null).
  r.delete('/automacao-grupos/:id', editar, async (req, res) => {
    const membro = membroDe(res);
    const linhas = ok(
      await deps.supabase
        .from('automacao_grupos')
        .delete()
        .eq('id', idDe(req))
        .eq('conta_id', membro.contaId)
        .select('id'),
    );
    if (!linhas[0]) throw naoEncontrado('Grupo não encontrado.');
    res.status(204).end();
  });

  r.put('/horario-comercial', editar, async (req, res) => {
    const membro = membroDe(res);
    const { faixas } = validar(corpoHorario, req.body);
    ok(await deps.supabase.rpc('salvar_horario_comercial', { p_conta_id: membro.contaId, p_faixas: faixas as NonNullable<Json> }));
    const linhas = ok(
      await deps.supabase
        .from('horarios_comerciais')
        .select('dia_semana, inicio, fim')
        .eq('conta_id', membro.contaId)
        .order('dia_semana')
        .order('inicio'),
    );
    res.json({
      faixas: linhas.map((l) => ({ diaSemana: l.dia_semana, inicio: l.inicio.slice(0, 5), fim: l.fim.slice(0, 5) })),
    });
  });

  return r;
}
