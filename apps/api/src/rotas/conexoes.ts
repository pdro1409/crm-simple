import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { exigir, membroDe } from '../auth.js';
import { gerarTokenWebhook, sha256 } from '../cripto.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Atualizacao } from '../db/cliente.js';
import { conflito, ErroApi, invalido, naoEncontrado } from '../erros.js';
import { descreverErro } from '../log.js';
import { escaparLike } from './contas.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';
import { conexaoDaConta, erroWebhookNaoConfigurado, provedorDaConexao, urlWebhook } from '../whatsapp/conexao.js';
import { ErroProvedor, type DadosConexaoProvedor, type EstadoConexao } from '../whatsapp/provedor.js';
import { ErroUrlInsegura, resolverUrlSegura } from '../whatsapp/url-segura.js';

const MSG_INSTANCIA_EM_USO = 'Esta instância já está ligada a outra conexão.';
const instanciaEmUso = () => conflito('instancia_em_uso', MSG_INSTANCIA_EM_USO);

/** 23505 do índice conexoes_instancia_unica vira o 409 de instância em uso. */
function mapearDuplicada(e: unknown): unknown {
  if (e instanceof ErroApi && (e.cause as { code?: string } | undefined)?.code === '23505') return instanciaEmUso();
  return e;
}

/**
 * URL base da Evolution. Quem cola a URL do painel (`https://evo.exemplo.com/manager/...`)
 * recebe a base da API: a Evolution v2 responde 404 nesse caminho. Query continua recusada adiante.
 */
export function normalizarUrlEvolution(u: string): string {
  const url = new URL(u);
  const i = url.pathname.search(/\/manager(\/|$)/i);
  if (i >= 0) url.pathname = url.pathname.slice(0, i);
  return url.toString().replace(/\/+(?=$|[?#])/, '');
}

const urlEvolution = z
  .url({ protocol: /^https?$/ })
  .max(500)
  .transform(normalizarUrlEvolution);

/** Traduz a falha do teste da Evolution numa mensagem que diz o que conferir. */
export function erroTesteEvolution(e: unknown, instancia: string) {
  if (e instanceof ErroProvedor && e.tipo === 'http') {
    if (e.status === 401 || e.status === 403)
      return invalido('token_recusado', 'A Evolution recusou o token. Use o token da instância (ou a API key global da Evolution).');
    if (e.status === 404)
      return invalido(
        'instancia_nao_encontrada',
        `A instância "${instancia}" não foi encontrada nessa Evolution. Confira o nome exatamente como aparece no painel (maiúsculas contam) e se a URL é a base da API, sem /manager.`,
      );
  }
  if (e instanceof ErroProvedor && (e.tipo === 'rede' || e.tipo === 'timeout' || e.tipo === 'url_bloqueada'))
    return invalido('evolution_inacessivel', 'Não foi possível acessar a Evolution nessa URL. Confira o endereço e se o servidor está no ar.');
  return invalido('evolution_inacessivel', 'Não foi possível acessar a instância na Evolution. Confira a URL, a instância e o token.');
}

const corpoCriar = z.object({
  nome: texto(80),
  evolutionUrl: urlEvolution,
  instancia: texto(200),
  token: texto(500),
  funilEntradaId: esquemaUuid,
});

const corpoEditar = z.object({
  nome: texto(80).optional(),
  evolutionUrl: urlEvolution.optional(),
  instancia: texto(200).optional(),
  token: texto(500).optional(),
  funilEntradaId: esquemaUuid.optional(),
});

/** Quem atende o número. O que cada um pode fazer nele vem do cargo. */
const corpoUsuarios = z.object({ usuarioIds: z.array(esquemaUuid).max(1000) });

export function rotasConexoes(deps: Deps): Router {
  const r = Router();
  r.use('/conexoes', exigir('conexoes.gerenciar'));

  async function garantirFunil(contaId: string, funilId: string) {
    const f = talvez(await deps.supabase.from('funis').select('id').eq('id', funilId).eq('conta_id', contaId).maybeSingle());
    if (!f) throw invalido('funil_invalido', 'Funil de entrada não encontrado nesta conta.');
  }

  /**
   * Confere a URL (SSRF) e se a instância já está ligada a outra conexão, testa a Evolution e
   * sobrescreve o webhook. Qualquer falha vira 4xx, antes de gravar.
   */
  async function testarEConfigurar(dados: DadosConexaoProvedor, conexaoId: string, tokenWebhook: string) {
    try {
      await resolverUrlSegura(dados.evolutionUrl, deps.urlSegura);
    } catch (e) {
      if (e instanceof ErroUrlInsegura) throw invalido('url_nao_permitida', e.message);
      throw e;
    }
    const outras = ok(
      await deps.supabase
        .from('conexoes')
        .select('id')
        .ilike('evolution_url', escaparLike(dados.evolutionUrl))
        .eq('instancia', dados.instancia)
        .neq('id', conexaoId)
        .limit(1),
    );
    if (outras.length > 0) throw instanciaEmUso();

    const provedor = deps.provedor(dados);
    let estado: EstadoConexao;
    try {
      estado = await provedor.estado();
    } catch (e) {
      deps.log.warn('teste da Evolution falhou', { conexaoId, ...descreverErro(e) });
      throw erroTesteEvolution(e, dados.instancia);
    }
    try {
      await provedor.configurarWebhook(urlWebhook(deps.config.apiUrl, conexaoId, tokenWebhook), tokenWebhook);
    } catch (e) {
      deps.log.warn('configuração do webhook falhou', { conexaoId, ...descreverErro(e) });
      throw erroWebhookNaoConfigurado(e);
    }
    return estado;
  }

  r.post('/conexoes', async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoCriar, req.body);
    await garantirFunil(membro.contaId, corpo.funilEntradaId);

    const id = randomUUID();
    const tokenWebhook = gerarTokenWebhook();
    const estado = await testarEConfigurar(
      { evolutionUrl: corpo.evolutionUrl, instancia: corpo.instancia, token: corpo.token },
      id,
      tokenWebhook,
    );

    const insercao = await deps.supabase
      .from('conexoes')
      .insert({
        id,
        conta_id: membro.contaId,
        nome: corpo.nome,
        evolution_url: corpo.evolutionUrl,
        instancia: corpo.instancia,
        token_final4: corpo.token.slice(-4),
        funil_entrada_id: corpo.funilEntradaId,
        status: estado,
        status_atualizado_em: new Date().toISOString(),
      })
      .select('*')
      .single();
    let conexao;
    try {
      conexao = ok(insercao);
    } catch (e) {
      throw mapearDuplicada(e);
    }

    try {
      ok(
        await deps.supabase.from('conexao_segredos').insert({
          conexao_id: id,
          conta_id: membro.contaId,
          token_cifrado: deps.cripto.cifrar(corpo.token),
          webhook_token_hash: sha256(tokenWebhook),
        }),
      );
      const membros = ok(await deps.supabase.from('membros').select('usuario_id').eq('conta_id', membro.contaId));
      ok(
        await deps.supabase
          .from('usuario_conexoes')
          .insert(membros.map((m) => ({ conta_id: membro.contaId, usuario_id: m.usuario_id, conexao_id: id }))),
      );
    } catch (e) {
      await deps.supabase.from('conexoes').delete().eq('id', id);
      throw e;
    }

    res.status(201).json(conexao);
  });

  r.patch('/conexoes/:id', async (req, res) => {
    const membro = membroDe(res);
    const atual = await conexaoDaConta(deps, membro.contaId, idDe(req));
    const corpo = validar(corpoEditar, req.body);
    if (corpo.funilEntradaId) await garantirFunil(membro.contaId, corpo.funilEntradaId);

    const mudouDestino =
      (corpo.evolutionUrl !== undefined && corpo.evolutionUrl !== atual.evolution_url) ||
      (corpo.instancia !== undefined && corpo.instancia !== atual.instancia);
    // O token guardado nunca vai para um destino novo: quem troca URL ou instância informa o token de novo.
    if (mudouDestino && corpo.token === undefined) {
      throw invalido('token_obrigatorio', 'Informe o token para trocar a URL ou a instância.');
    }

    const mudancas: Atualizacao<'conexoes'> = {};
    if (corpo.nome !== undefined) mudancas.nome = corpo.nome;
    if (corpo.funilEntradaId !== undefined) mudancas.funil_entrada_id = corpo.funilEntradaId;

    if (corpo.token !== undefined) {
      const dados: DadosConexaoProvedor = {
        evolutionUrl: corpo.evolutionUrl ?? atual.evolution_url,
        instancia: corpo.instancia ?? atual.instancia,
        token: corpo.token,
      };
      // Hash lido antes de falar com a Evolution: o novo só é gravado se o guardado ainda for este (mesma trava de
      // reconfigurarWebhook). Se outra atualização gravou no meio, nada é sobrescrito e a resposta é 409.
      const lido = talvez(
        await deps.supabase
          .from('conexao_segredos')
          .select('webhook_token_hash')
          .eq('conexao_id', atual.id)
          .eq('conta_id', membro.contaId)
          .maybeSingle(),
      );
      if (!lido) throw naoEncontrado('Segredo da conexão não encontrado.');
      const tokenWebhook = gerarTokenWebhook();
      const estado = await testarEConfigurar(dados, atual.id, tokenWebhook);
      const gravadas = ok(
        await deps.supabase
          .from('conexao_segredos')
          .update({ token_cifrado: deps.cripto.cifrar(dados.token), webhook_token_hash: sha256(tokenWebhook) })
          .eq('conexao_id', atual.id)
          .eq('conta_id', membro.contaId)
          .eq('webhook_token_hash', lido.webhook_token_hash)
          .select('conexao_id'),
      );
      if (gravadas.length === 0) {
        deps.log.warn('atualização da conexão concorrente: outra gravou o token do webhook antes; nada sobrescrito', {
          conexaoId: atual.id,
          contaId: membro.contaId,
        });
        throw conflito('conexao_em_atualizacao', 'Outra atualização desta conexão está em andamento. Tente de novo.');
      }
      Object.assign(mudancas, {
        evolution_url: dados.evolutionUrl,
        instancia: dados.instancia,
        token_final4: dados.token.slice(-4),
        status: estado,
        status_atualizado_em: new Date().toISOString(),
      });
    }
    // Só nome ou funil: nada vai à Evolution (ela fora do ar não impede renomear). As conexões existentes recebem a
    // lista de eventos atual pelo comando `reaplicar-webhooks`.

    if (Object.keys(mudancas).length === 0) {
      res.json(atual);
      return;
    }
    let conexao;
    try {
      conexao = ok(
        await deps.supabase
          .from('conexoes')
          .update(mudancas)
          .eq('id', atual.id)
          .eq('conta_id', membro.contaId)
          .select('*')
          .single(),
      );
    } catch (e) {
      throw mapearDuplicada(e);
    }
    res.json(conexao);
  });

  r.delete('/conexoes/:id', async (req, res) => {
    const membro = membroDe(res);
    const conexao = await conexaoDaConta(deps, membro.contaId, idDe(req));
    const { count, error } = await deps.supabase
      .from('conversas')
      .select('id', { count: 'exact', head: true })
      .eq('conexao_id', conexao.id)
      .eq('conta_id', membro.contaId);
    if (error) ok({ data: null, error });
    if ((count ?? 0) > 0) throw conflito('conexao_com_conversas', 'A conexão tem conversas e não pode ser excluída.');
    ok(
      await deps.supabase.from('conexoes').delete().eq('id', conexao.id).eq('conta_id', membro.contaId),
      { '23503': 'A conexão tem conversas e não pode ser excluída.' },
    );
    res.status(204).end();
  });

  r.get('/conexoes/:id/qr', async (req, res) => {
    const membro = membroDe(res);
    const conexao = await conexaoDaConta(deps, membro.contaId, idDe(req));
    const provedor = await provedorDaConexao(deps, conexao);
    const estado = await provedor.estado();
    if (estado === 'conectado') {
      await salvarEstado(deps, conexao.id, membro.contaId, estado);
      res.json({ conectado: true });
      return;
    }
    const qr = await provedor.qr();
    res.json({ qrBase64: qr.qrBase64, codigo: qr.codigo, pairingCode: qr.pairingCode });
  });

  r.post('/conexoes/:id/desconectar', async (req, res) => {
    const membro = membroDe(res);
    const conexao = await conexaoDaConta(deps, membro.contaId, idDe(req));
    const provedor = await provedorDaConexao(deps, conexao);
    await provedor.desconectar();
    res.json(await salvarEstado(deps, conexao.id, membro.contaId, 'desconectado'));
  });

  r.post('/conexoes/:id/sincronizar', async (req, res) => {
    const membro = membroDe(res);
    const conexao = await conexaoDaConta(deps, membro.contaId, idDe(req));
    const provedor = await provedorDaConexao(deps, conexao);
    const estado = await provedor.estado();
    res.json(await salvarEstado(deps, conexao.id, membro.contaId, estado));
  });

  /** Substitui quem atende o número (o router inteiro exige conexoes.gerenciar). */
  r.put('/conexoes/:id/usuarios', async (req, res) => {
    const membro = membroDe(res);
    const conexao = await conexaoDaConta(deps, membro.contaId, idDe(req));
    const ids = [...new Set(validar(corpoUsuarios, req.body).usuarioIds)];
    if (ids.length > 0) {
      const membros = ok(
        await deps.supabase.from('membros').select('usuario_id').eq('conta_id', membro.contaId).in('usuario_id', ids),
      );
      if (membros.length !== ids.length) throw invalido('usuario_invalido', 'Algum usuário não é membro desta conta.');
    }
    ok(
      await deps.supabase
        .from('usuario_conexoes')
        .delete()
        .eq('conexao_id', conexao.id)
        .eq('conta_id', membro.contaId),
    );
    if (ids.length > 0) {
      ok(
        await deps.supabase
          .from('usuario_conexoes')
          .insert(ids.map((usuarioId) => ({ conta_id: membro.contaId, usuario_id: usuarioId, conexao_id: conexao.id }))),
      );
    }
    res.json({ usuarioIds: ids });
  });

  return r;
}

async function salvarEstado(deps: Deps, conexaoId: string, contaId: string, status: EstadoConexao) {
  return ok(
    await deps.supabase
      .from('conexoes')
      .update({ status, status_atualizado_em: new Date().toISOString() })
      .eq('id', conexaoId)
      .eq('conta_id', contaId)
      .select('*')
      .single(),
  );
}
