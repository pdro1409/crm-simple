import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { criarWorker, type OpcoesWorker } from '../src/automacoes/worker.js';
import type { Supabase } from '../src/db/cliente.js';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const TELEFONE = '5511987654321';

interface NoTeste {
  id: string;
  tipo: string;
  config: Record<string, unknown>;
}
type ArestaTeste = [origem: string, saida: string, destino: string];

describe('automações', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  async function cenario(comLead = true) {
    const base = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(base.admin, base.funil.id);
    const etapas = [...base.funil.etapas].sort((a, b) => a.posicao - b.posicao);
    let conversa: { id: string; lead_id: string } | null = null;
    if (comLead) {
      await amb.webhook(webhook, mensagemTexto(TELEFONE, 'oi'));
      const { data } = await amb.admin.from('conversas').select('id, lead_id').eq('conta_id', base.contaId).single();
      conversa = data!;
    }
    return { ...base, webhook, conexao, etapas, conversa: conversa!, leadId: conversa?.lead_id as string };
  }

  function grafo(gatilho: Record<string, unknown>, nos: NoTeste[], arestas: ArestaTeste[]) {
    return {
      nos: [{ id: 'gatilho', tipo: 'gatilho', config: gatilho }, ...nos].map((n) => ({ ...n, posicao: { x: 0, y: 0 } })),
      arestas: arestas.map(([origem, saida, destino], i) => ({ id: `a${i}`, origem, saida, destino })),
    };
  }

  /** Cria, salva o rascunho e publica. Devolve o id. */
  async function publicarFluxo(
    admin: Usuario,
    gatilho: Record<string, unknown>,
    nos: NoTeste[],
    arestas: ArestaTeste[],
    opcoes: Record<string, unknown> = {},
  ): Promise<string> {
    const c = await amb.api(admin).post('/api/automacoes').send({ nome: 'Fluxo de teste', gatilho });
    expect(c.status).toBe(201);
    const p = await amb
      .api(admin)
      .patch(`/api/automacoes/${c.body.id}`)
      .send({ grafo: grafo(gatilho, nos, arestas), ...opcoes });
    expect(p.status).toBe(200);
    const pub = await amb.api(admin).post(`/api/automacoes/${c.body.id}/publicar`);
    expect(pub.status, JSON.stringify(pub.body)).toBe(200);
    return c.body.id;
  }

  async function execucoes(automacaoId: string) {
    const { data } = await amb.admin
      .from('automacao_execucoes')
      .select('*')
      .eq('automacao_id', automacaoId)
      .order('iniciado_em');
    return data!;
  }

  /** Faz a espera vencer pelo relógio do banco: `ate` e `proximo_em` no passado. */
  async function vencerEspera(execucaoId: string) {
    const { data } = await amb.admin.from('automacao_execucoes').select('esperando').eq('id', execucaoId).single();
    const passado = new Date(Date.now() - 60_000).toISOString();
    const esperando = data!.esperando ? { ...(data!.esperando as Record<string, unknown>), ate: passado } : null;
    await amb.admin.from('automacao_execucoes').update({ proximo_em: passado, esperando }).eq('id', execucaoId);
  }

  async function passos(execucaoId: string) {
    const { data } = await amb.admin
      .from('automacao_passos')
      .select('no_id, status, saida, detalhe, mensagem_id')
      .eq('execucao_id', execucaoId)
      .order('iniciado_em');
    return data!;
  }

  /**
   * Worker cujo cliente do banco passa as chamadas rpc por `trocar` (falhas simuladas). `trocar` devolve null
   * para seguir com a chamada real.
   */
  function workerInterceptado(
    trocar: (nome: string, real: () => PromiseLike<unknown>) => PromiseLike<unknown> | null,
    opcoes: OpcoesWorker = {},
  ) {
    const sb = amb.deps.supabase;
    const proxy = new Proxy(sb, {
      get(alvo, prop) {
        if (prop === 'rpc') {
          return (nome: string, args?: unknown, op?: unknown) => {
            const real = () => (alvo.rpc as (...a: unknown[]) => PromiseLike<unknown>)(nome, args, op);
            return trocar(nome, real) ?? real();
          };
        }
        const v = Reflect.get(alvo, prop, alvo);
        return typeof v === 'function' ? v.bind(alvo) : v;
      },
    }) as Supabase;
    return criarWorker({ ...amb.deps, supabase: proxy }, opcoes);
  }

  const envioTexto = (texto: string, extra: Record<string, unknown> = {}): NoTeste => ({
    id: 'env',
    tipo: 'enviar_mensagem',
    config: { tipo: 'texto', texto, ...extra },
  });

  // -------------------------------------------------------------------------
  // CRUD e permissões
  // -------------------------------------------------------------------------

  it('CRUD: criar, salvar rascunho, validar, publicar, pausar, ativar, duplicar, excluir (com permissões)', async () => {
    const { admin, contaId, conexao, etapas } = await cenario(false);
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const outra = await amb.criarConta();

    expect((await amb.api(atendente).post('/api/automacoes').send({ nome: 'X', gatilho: { tipo: 'manual' } })).status).toBe(403);
    expect((await amb.api(admin).post('/api/automacoes').send({ nome: 'X', gatilho: { tipo: 'webhook' } })).status).toBe(422);

    const c = await amb.api(admin).post('/api/automacoes').send({ nome: 'Boas-vindas', gatilho: { tipo: 'lead_novo' } });
    expect(c.status).toBe(201);
    expect(c.body).toMatchObject({ status: 'rascunho', nome: 'Boas-vindas', rascunho: { gatilho_tipo: 'lead_novo' } });
    expect(c.body.rascunho.grafo.nos).toEqual([
      { id: 'gatilho', tipo: 'gatilho', config: { tipo: 'lead_novo' }, posicao: { x: 0, y: 0 } },
    ]);
    const id: string = c.body.id;

    // Forma inválida → 422; rascunho com config incompleta é aceito.
    const forma = await amb.api(admin).patch(`/api/automacoes/${id}`).send({ grafo: { nos: [], arestas: [] } });
    expect(forma.status).toBe(422);
    expect(forma.body.erro.codigo).toBe('grafo_invalido');
    expect(forma.body.erros[0].mensagem).toMatch(/gatilho/);
    const incompleto = grafo({ tipo: 'lead_novo' }, [{ id: 'mov', tipo: 'mover_etapa', config: {} }], [['gatilho', 'padrao', 'mov']]);
    const salvo = await amb.api(admin).patch(`/api/automacoes/${id}`).send({ grafo: incompleto, reentrada: 'uma_vez', nome: 'Boas-vindas 2' });
    expect(salvo.status).toBe(200);
    expect(salvo.body).toMatchObject({ nome: 'Boas-vindas 2', rascunho: { reentrada: 'uma_vez' } });
    expect((await amb.api(admin).patch(`/api/automacoes/${id}`).send({ grafo: { nos: [{ id: 'g', tipo: 'gatilho', config: { x: 'y'.repeat(300_000) } }], arestas: [] } })).status).toBe(
      422,
    );

    // Publicar com config incompleta → 422 com erros por nó.
    const inval = await amb.api(admin).post(`/api/automacoes/${id}/publicar`);
    expect(inval.status).toBe(422);
    expect(inval.body.erro.codigo).toBe('grafo_invalido');
    expect(inval.body.erros.some((e: { noId?: string }) => e.noId === 'mov')).toBe(true);

    // Referência a etapa de outra conta → 422.
    const outraEtapa = outra.funil.etapas[0]!.id;
    await amb.api(admin).patch(`/api/automacoes/${id}`).send({
      grafo: grafo({ tipo: 'lead_novo' }, [{ id: 'mov', tipo: 'mover_etapa', config: { etapaId: outraEtapa } }], [['gatilho', 'padrao', 'mov']]),
    });
    const ref = await amb.api(admin).post(`/api/automacoes/${id}/publicar`);
    expect(ref.status).toBe(422);
    expect(ref.body.erros).toEqual([{ noId: 'mov', mensagem: 'A etapa escolhida não existe mais.' }]);

    // Válido → publica e fica ativa.
    await amb.api(admin).patch(`/api/automacoes/${id}`).send({
      grafo: grafo({ tipo: 'lead_novo' }, [{ id: 'mov', tipo: 'mover_etapa', config: { etapaId: etapas[1]!.id } }], [['gatilho', 'padrao', 'mov']]),
    });
    expect((await amb.api(atendente).post(`/api/automacoes/${id}/publicar`)).status).toBe(403);
    expect((await amb.api(outra.admin).post(`/api/automacoes/${id}/publicar`)).status).toBe(404);
    const pub = await amb.api(admin).post(`/api/automacoes/${id}/publicar`);
    expect(pub.status).toBe(200);
    expect(pub.body).toMatchObject({ status: 'ativa', precisa_revisao: false });
    const { data: versoes } = await amb.admin.from('automacao_versoes').select('numero, gatilho_tipo, gatilho_config, reentrada').eq('automacao_id', id);
    expect(versoes).toEqual([{ numero: 1, gatilho_tipo: 'lead_novo', gatilho_config: {}, reentrada: 'uma_vez' }]);

    // Outra conta não enxerga; atendente não administra.
    expect((await amb.api(outra.admin).patch(`/api/automacoes/${id}`).send({ nome: 'x' })).status).toBe(404);
    expect((await amb.api(outra.admin).post(`/api/automacoes/${id}/pausar`)).status).toBe(404);
    expect((await amb.api(outra.admin).delete(`/api/automacoes/${id}`)).status).toBe(404);
    expect((await amb.api(atendente).post(`/api/automacoes/${id}/pausar`)).status).toBe(403);
    expect((await amb.api(atendente).delete(`/api/automacoes/${id}`)).status).toBe(403);

    // Excluir ativa → 409. Pausar, ativar, pausar.
    const del = await amb.api(admin).delete(`/api/automacoes/${id}`);
    expect(del.status).toBe(409);
    expect(del.body.erro.codigo).toBe('automacao_ativa');
    expect((await amb.api(admin).post(`/api/automacoes/${id}/pausar`)).body.status).toBe('pausada');
    expect((await amb.api(admin).post(`/api/automacoes/${id}/ativar`)).body.status).toBe('ativa');
    expect((await amb.api(admin).post(`/api/automacoes/${id}/pausar`)).body.status).toBe('pausada');

    // Duplicar → rascunho novo sem versão; ativar sem versão → 409.
    const dup = await amb.api(admin).post(`/api/automacoes/${id}/duplicar`);
    expect(dup.status).toBe(201);
    const { data: copia } = await amb.admin.from('automacoes').select('nome, status, versao_publicada_id').eq('id', dup.body.id).single();
    expect(copia).toEqual({ nome: 'Boas-vindas 2 (cópia)', status: 'rascunho', versao_publicada_id: null });
    const { data: rascCopia } = await amb.admin.from('automacao_rascunhos').select('reentrada, grafo').eq('automacao_id', dup.body.id).single();
    expect(rascCopia!.reentrada).toBe('uma_vez');
    expect((rascCopia!.grafo as { nos: unknown[] }).nos).toHaveLength(2);
    const ativarCopia = await amb.api(admin).post(`/api/automacoes/${dup.body.id}/ativar`);
    expect(ativarCopia.status).toBe(409);
    expect((await amb.api(admin).post(`/api/automacoes/${dup.body.id}/pausar`)).status).toBe(409);

    // Excluir pausada → 204; depois some.
    expect((await amb.api(admin).delete(`/api/automacoes/${id}`)).status).toBe(204);
    expect((await amb.api(admin).patch(`/api/automacoes/${id}`).send({ nome: 'x' })).status).toBe(404);
    expect((await amb.api(admin).delete(`/api/automacoes/${dup.body.id}`)).status).toBe(204);
  });

  it('mídia do fluxo: admin sobe em {conta}/automacoes; atendente não; imagem com formato errado → 422', async () => {
    const { admin, contaId, conexao } = await cenario(false);
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const r = await amb
      .api(admin)
      .post('/api/automacoes/midia')
      .field('tipo', 'imagem')
      .attach('arquivo', Buffer.from('png-falso'), { filename: 'foto.png', contentType: 'image/png' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ mime: 'image/png', nome: 'foto.png' });
    expect(r.body.path).toMatch(new RegExp(`^${contaId}/automacoes/[0-9a-f-]{36}\\.png$`));

    const doc = await amb
      .api(admin)
      .post('/api/automacoes/midia')
      .field('tipo', 'documento')
      .attach('arquivo', Buffer.from('%PDF'), { filename: 'proposta.pdf', contentType: 'application/pdf' });
    expect(doc.status).toBe(201);
    expect(doc.body.path).toMatch(/\.pdf$/);

    const errado = await amb
      .api(admin)
      .post('/api/automacoes/midia')
      .field('tipo', 'imagem')
      .attach('arquivo', Buffer.from('%PDF'), { filename: 'x.pdf', contentType: 'application/pdf' });
    expect(errado.status).toBe(422);
    const proib = await amb
      .api(atendente)
      .post('/api/automacoes/midia')
      .field('tipo', 'imagem')
      .attach('arquivo', Buffer.from('png'), { filename: 'f.png', contentType: 'image/png' });
    expect(proib.status).toBe(403);
  });

  it('horário comercial: admin substitui as faixas; atendente 403; sobreposição 422', async () => {
    const { admin, contaId } = await cenario(false);
    const atendente = await amb.criarMembro(contaId, 'Atendente');
    const faixas = [
      { diaSemana: 1, inicio: '09:00', fim: '12:00' },
      { diaSemana: 1, inicio: '13:00', fim: '18:00' },
      { diaSemana: 6, inicio: '08:00', fim: '24:00' },
    ];
    const r = await amb.api(admin).put('/api/horario-comercial').send({ faixas });
    expect(r.status).toBe(200);
    expect(r.body.faixas).toEqual(faixas);
    expect((await amb.api(atendente).put('/api/horario-comercial').send({ faixas })).status).toBe(403);
    const sob = await amb
      .api(admin)
      .put('/api/horario-comercial')
      .send({ faixas: [{ diaSemana: 2, inicio: '09:00', fim: '12:00' }, { diaSemana: 2, inicio: '11:00', fim: '13:00' }] });
    expect(sob.status).toBe(422);
    expect(sob.body.erro.codigo).toBe('faixas_sobrepostas');
    expect((await amb.api(admin).put('/api/horario-comercial').send({ faixas: [{ diaSemana: 2, inicio: '12:00', fim: '09:00' }] })).status).toBe(422);
    expect((await amb.api(admin).put('/api/horario-comercial').send({ faixas: [] })).body.faixas).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // Motor ponta a ponta
  // -------------------------------------------------------------------------

  it('ponta a ponta: lead novo → envia com variável → move etapa → rodízio → espera resposta → respondeu', async () => {
    const { admin, contaId, conexao, webhook, etapas } = await cenario(false);
    const at1 = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const at2 = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const { data: tag } = await amb.admin.from('tags').insert({ conta_id: contaId, nome: 'Respondeu', cor: 'verde' }).select('id').single();

    const id = await publicarFluxo(
      admin,
      { tipo: 'lead_novo', conexaoId: conexao.id },
      [
        envioTexto('Olá {{primeiro_nome}}, bem-vindo!', { textoSemNome: 'cliente' }),
        { id: 'mov', tipo: 'mover_etapa', config: { etapaId: etapas[1]!.id } },
        { id: 'rod', tipo: 'rodizio', config: { usuarioIds: [at1.id, at2.id] } },
        { id: 'esp', tipo: 'esperar_resposta', config: { quantidade: 1, unidade: 'horas' } },
        { id: 'tag', tipo: 'aplicar_tag', config: { tagId: tag!.id } },
      ],
      [
        ['gatilho', 'padrao', 'env'],
        ['env', 'padrao', 'mov'],
        ['mov', 'padrao', 'rod'],
        ['rod', 'padrao', 'esp'],
        ['esp', 'respondeu', 'tag'],
      ],
    );

    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'oi', { pushName: 'Cliente Teste' }));
    const worker = amb.worker();
    const volta = await worker.executarVolta();
    expect(volta.erros).toBe(0);

    expect(amb.fake.enviosTexto).toEqual([{ numero: TELEFONE, texto: 'Olá Cliente, bem-vindo!' }]);
    const [exec] = await execucoes(id);
    expect(exec).toMatchObject({ status: 'esperando', no_atual: 'esp', trava_token: null });
    expect(exec!.esperando).toMatchObject({ tipo: 'resposta' });

    const { data: msg } = await amb.admin.from('mensagens').select('origem, status, enviado_por, texto').eq('conta_id', contaId).eq('direcao', 'saida').single();
    expect(msg).toEqual({ origem: 'automacao', status: 'enviada', enviado_por: null, texto: 'Olá Cliente, bem-vindo!' });
    const { data: lead } = await amb.admin.from('leads').select('id, etapa_id').eq('conta_id', contaId).single();
    expect(lead!.etapa_id).toBe(etapas[1]!.id);
    const { data: conv } = await amb.admin.from('conversas').select('responsavel_id').eq('lead_id', lead!.id).single();
    expect(conv!.responsavel_id).toBe(at1.id);
    const { data: mov } = await amb.admin.from('lead_movimentos').select('motivo').eq('lead_id', lead!.id).order('criado_em');
    expect(mov!.map((m) => m.motivo)).toEqual(['entrada', 'automacao']);

    // O lead responde: a espera acorda e segue por "respondeu".
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'quero saber mais'));
    await worker.executarVolta();
    const [fim] = await execucoes(id);
    expect(fim).toMatchObject({ status: 'concluida', no_atual: 'tag' });
    expect((await passos(fim!.id)).map((p) => [p.no_id, p.status, p.saida])).toEqual([
      ['env', 'ok', 'padrao'],
      ['mov', 'ok', 'padrao'],
      ['rod', 'ok', 'padrao'],
      ['esp', 'ok', 'respondeu'],
      ['tag', 'ok', 'padrao'],
    ]);
    const { data: tags } = await amb.admin.from('lead_tags').select('tag_id').eq('lead_id', lead!.id);
    expect(tags).toEqual([{ tag_id: tag!.id }]);
  });

  it('mensagem de automação não vira responsável nem zera não lidas', async () => {
    const { admin, conversa, leadId } = await cenario();
    const id = await publicarFluxo(admin, { tipo: 'manual' }, [envioTexto('Oi {{nome}}')], [['gatilho', 'padrao', 'env']]);
    expect((await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({})).status).toBe(202);
    await amb.worker().executarVolta();
    expect(amb.fake.enviosTexto).toEqual([{ numero: TELEFONE, texto: 'Oi Cliente Teste' }]);
    const { data: conv } = await amb.admin.from('conversas').select('responsavel_id, nao_lidas').eq('id', conversa.id).single();
    expect(conv).toEqual({ responsavel_id: null, nao_lidas: 1 });
    const [exec] = await execucoes(id);
    expect(exec!.status).toBe('concluida');
  });

  it('condição de saída: negócio da execução em etapa final cancela a execução ao acordar', async () => {
    const { admin, leadId, etapas } = await cenario();
    const id = await publicarFluxo(
      admin,
      { tipo: 'lead_entrou_etapa', etapaId: etapas[1]!.id },
      [{ id: 'esp', tipo: 'esperar_tempo', config: { quantidade: 10, unidade: 'minutos' } }, envioTexto('lembrete')],
      [
        ['gatilho', 'padrao', 'esp'],
        ['esp', 'padrao', 'env'],
      ],
    );
    const negocio = await amb.negocioDoLead(leadId);
    expect((await amb.api(admin).post(`/api/negocios/${negocio.id}/mover`).send({ etapaId: etapas[1]!.id })).status).toBe(200);
    const worker = amb.worker();
    await worker.executarVolta();
    const [exec] = await execucoes(id);
    expect(exec).toMatchObject({ status: 'esperando', no_atual: 'esp', negocio_id: negocio.id });

    expect((await amb.api(admin).post(`/api/negocios/${negocio.id}/mover`).send({ etapaId: etapas[2]!.id })).status).toBe(200);
    await amb.admin.from('automacao_execucoes').update({ proximo_em: new Date(Date.now() - 1000).toISOString() }).eq('id', exec!.id);
    await worker.executarVolta();
    const [fim] = await execucoes(id);
    expect(fim).toMatchObject({ status: 'cancelada', motivo_fim: 'etapa_final' });
    expect(amb.fake.enviosTexto).toEqual([]);
  });

  it('condição de saída: execução sem negócio (gatilho manual) não sai pela etapa final', async () => {
    const { admin, leadId, etapas } = await cenario();
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'esp', tipo: 'esperar_tempo', config: { quantidade: 10, unidade: 'minutos' } }, envioTexto('lembrete')],
      [
        ['gatilho', 'padrao', 'esp'],
        ['esp', 'padrao', 'env'],
      ],
    );
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    const worker = amb.worker();
    await worker.executarVolta();
    const [exec] = await execucoes(id);
    expect(exec).toMatchObject({ status: 'esperando', negocio_id: null });

    expect((await amb.moverNegocioDoLead(admin, leadId, etapas[2]!.id)).status).toBe(200);
    await vencerEspera(exec!.id);
    await worker.executarVolta();
    const [fim] = await execucoes(id);
    expect(fim!.status).toBe('concluida');
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['lembrete']);
  });

  it('condição "está na etapa": sem negócio na execução olha os negócios do lead; com negócio, a etapa dele', async () => {
    const { admin, contaId, leadId, etapas } = await cenario();
    const cond = (etapaId: string): NoTeste => ({ id: 'cond', tipo: 'condicao', config: { teste: 'esta_na_etapa', etapaId } });
    const sim = envioTexto('sim');
    const nao: NoTeste = { id: 'env2', tipo: 'enviar_mensagem', config: { tipo: 'texto', texto: 'nao' } };
    const arestas: ArestaTeste[] = [
      ['gatilho', 'padrao', 'cond'],
      ['cond', 'sim', 'env'],
      ['cond', 'nao', 'env2'],
    ];
    // Lead com um negócio na entrada e outro (criado à mão) na etapa 1: sem negócio na execução, basta um deles.
    const criado = await amb.api(admin).post('/api/negocios').send({ leadId, etapaId: etapas[1]!.id });
    expect(criado.status).toBe(201);
    const manual = await publicarFluxo(admin, { tipo: 'manual' }, [cond(etapas[1]!.id), sim, nao], arestas);
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${manual}/disparar`).send({});
    // Sem ritmo por conexão: os dois fluxos enviam pela mesma conexão em seguida.
    await amb.worker({ intervaloEnvioMs: 0 }).executarVolta();
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['sim']);

    // Gatilho de etapa: a execução é do negócio que entrou na etapa 1; a condição olha só ele (o outro está na etapa 0).
    amb.fake.enviosTexto = [];
    const porEtapa = await publicarFluxo(
      admin,
      { tipo: 'lead_entrou_etapa', etapaId: etapas[1]!.id },
      [cond(etapas[0]!.id), sim, nao],
      arestas,
    );
    const { data: outro } = await amb.admin
      .from('negocios')
      .insert({ conta_id: contaId, lead_id: leadId, funil_id: (await amb.negocioDoLead(leadId)).funil_id, etapa_id: etapas[0]!.id })
      .select('id')
      .single();
    expect((await amb.api(admin).post(`/api/negocios/${outro!.id}/mover`).send({ etapaId: etapas[1]!.id })).status).toBe(200);
    await amb.worker({ intervaloEnvioMs: 0 }).executarVolta();
    const [exec] = await execucoes(porEtapa);
    expect(exec).toMatchObject({ status: 'concluida', negocio_id: outro!.id });
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['nao']);
  });

  it('esperar tempo: ao vencer segue pela saída padrão', async () => {
    const { admin, leadId } = await cenario();
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'esp', tipo: 'esperar_tempo', config: { quantidade: 1, unidade: 'minutos' } }, envioTexto('depois de 1 min')],
      [
        ['gatilho', 'padrao', 'esp'],
        ['esp', 'padrao', 'env'],
      ],
    );
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    const worker = amb.worker();
    await worker.executarVolta();
    const [exec] = await execucoes(id);
    expect(new Date(exec!.proximo_em!).getTime()).toBeGreaterThan(Date.now() + 50_000);
    // O fim da espera foi calculado pelo banco (now() + 1 min).
    const ate = new Date((exec!.esperando as { ate: string }).ate).getTime();
    expect(Math.abs(ate - new Date(exec!.proximo_em!).getTime())).toBeLessThan(1000);
    // proximo_em vencido, mas o ate ainda não: a decisão é pelo relógio do banco, então continua esperando.
    await amb.admin.from('automacao_execucoes').update({ proximo_em: new Date(Date.now() - 1000).toISOString() }).eq('id', exec!.id);
    await amb.worker().executarVolta();
    const [aindaEsperando] = await execucoes(id);
    expect(aindaEsperando).toMatchObject({ status: 'esperando', no_atual: 'esp' });
    expect((aindaEsperando!.esperando as { desde: string }).desde).toBe((exec!.esperando as { desde: string }).desde);
    expect(amb.fake.enviosTexto).toEqual([]);
    // Agora vencida no banco.
    await vencerEspera(exec!.id);
    await amb.worker().executarVolta();
    const [fim] = await execucoes(id);
    expect(fim!.status).toBe('concluida');
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['depois de 1 min']);
  });

  it('esperar resposta sem resposta: segue por nao_respondeu quando vence', async () => {
    const { admin, leadId } = await cenario();
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'esp', tipo: 'esperar_resposta', config: { quantidade: 5, unidade: 'minutos' } }, envioTexto('sumiu?')],
      [
        ['gatilho', 'padrao', 'esp'],
        ['esp', 'nao_respondeu', 'env'],
      ],
    );
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    await amb.worker().executarVolta();
    const [exec] = await execucoes(id);
    await vencerEspera(exec!.id);
    await amb.worker().executarVolta();
    const [fim] = await execucoes(id);
    expect(fim!.status).toBe('concluida');
    expect((await passos(fim!.id)).map((p) => [p.no_id, p.saida])).toEqual([
      ['esp', 'nao_respondeu'],
      ['env', 'padrao'],
    ]);
  });

  it('teto de 10 mensagens de automação por lead em 24 h: o nó fica pulado', async () => {
    const { admin, contaId, conversa, leadId } = await cenario();
    await amb.admin.from('mensagens').insert(
      Array.from({ length: 10 }, (_, i) => ({
        conta_id: contaId,
        conversa_id: conversa.id,
        direcao: 'saida' as const,
        origem: 'automacao' as const,
        tipo: 'texto' as const,
        texto: `auto ${i}`,
        status: 'enviada' as const,
      })),
    );
    const id = await publicarFluxo(admin, { tipo: 'manual' }, [envioTexto('mais uma')], [['gatilho', 'padrao', 'env']]);
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    await amb.worker().executarVolta();
    const [exec] = await execucoes(id);
    expect(exec!.status).toBe('concluida');
    expect(await passos(exec!.id)).toEqual([{ no_id: 'env', status: 'pulado', saida: 'padrao', detalhe: 'teto_24h', mensagem_id: null }]);
    expect(amb.fake.enviosTexto).toEqual([]);
  });

  it('retomada: envio que nunca chegou ao provedor vira falha reenviável; nada é reenviado sozinho', async () => {
    const { admin, contaId, leadId } = await cenario();
    const id = await publicarFluxo(admin, { tipo: 'manual' }, [envioTexto('uma vez só')], [['gatilho', 'padrao', 'env']]);
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});

    // Simula o worker que caiu: reivindicou, gravou a mensagem + passo iniciado e morreu antes do provedor.
    await amb.admin.rpc('automacoes_consumir_eventos', { p_limite: 100 });
    const { data: lote } = await amb.admin.rpc('automacoes_reivindicar', { p_limite: 50, p_lease_segundos: 120 });
    const exec = lote!.find((x) => x.automacao_id === id)!;
    const { data: inicio, error } = await amb.admin.rpc('automacao_iniciar_envio', {
      p_conta_id: contaId,
      p_execucao_id: exec.id,
      p_trava_token: exec.trava_token,
      p_no_id: 'env',
      p_tipo: 'texto',
      p_texto: 'uma vez só',
    });
    expect(error).toBeNull();
    await amb.admin.from('automacao_execucoes').update({ trava_ate: new Date(Date.now() - 1000).toISOString() }).eq('id', exec.id);

    await amb.worker().executarVolta();
    expect(amb.fake.enviosTexto).toEqual([]);
    const [fim] = await execucoes(id);
    expect(fim!.status).toBe('concluida');
    expect(await passos(fim!.id)).toEqual([
      { no_id: 'env', status: 'erro', saida: 'padrao', detalhe: 'envio_interrompido', mensagem_id: inicio![0]!.mensagem_id },
    ]);
    const { data: msgs } = await amb.admin.from('mensagens').select('status, erro').eq('conta_id', contaId).eq('origem', 'automacao');
    expect(msgs).toHaveLength(1);
    expect(msgs![0]!.status).toBe('falhou');
    expect(msgs![0]!.erro).toMatch(/interrompido/);
  });

  /** Worker que caiu depois de passar a mensagem ao provedor (passo 'iniciado' com provedor_em), lease vencido. */
  async function envioSemConfirmacao(texto: string) {
    const base = await cenario();
    const id = await publicarFluxo(base.admin, { tipo: 'manual' }, [envioTexto(texto)], [['gatilho', 'padrao', 'env']]);
    await amb.api(base.admin).post(`/api/leads/${base.leadId}/automacoes/${id}/disparar`).send({});
    await amb.admin.rpc('automacoes_consumir_eventos', { p_limite: 100 });
    const { data: lote } = await amb.admin.rpc('automacoes_reivindicar', { p_limite: 50, p_lease_segundos: 120 });
    const exec = lote!.find((x) => x.automacao_id === id)!;
    const { data: inicio } = await amb.admin.rpc('automacao_iniciar_envio', {
      p_conta_id: base.contaId,
      p_execucao_id: exec.id,
      p_trava_token: exec.trava_token,
      p_no_id: 'env',
      p_tipo: 'texto',
      p_texto: texto,
    });
    const passoId = inicio![0]!.passo_id!;
    const mensagemId = inicio![0]!.mensagem_id!;
    expect(
      (await amb.admin.rpc('automacao_marcar_envio', { p_execucao_id: exec.id, p_trava_token: exec.trava_token, p_passo_id: passoId })).error,
    ).toBeNull();
    await amb.admin.from('automacao_execucoes').update({ trava_ate: new Date(Date.now() - 1000).toISOString() }).eq('id', exec.id);
    return { ...base, id, execId: exec.id, passoId, mensagemId };
  }

  it('retomada: envio sem confirmação há menos de 10 min fica no nó; depois de 10 min vira falha reenviável', async () => {
    const { contaId, id, execId, passoId, mensagemId } = await envioSemConfirmacao('talvez tenha saído');

    // Menos de 10 min desde a ida ao provedor: não fecha, volta a checar quando fizer 10 min.
    await amb.worker().executarVolta();
    expect(amb.fake.enviosTexto).toEqual([]);
    const [esperando] = await execucoes(id);
    expect(esperando).toMatchObject({ status: 'ativa', no_atual: 'env', trava_token: null });
    expect(new Date(esperando!.proximo_em!).getTime()).toBeGreaterThan(Date.now() + 9 * 60_000);
    expect(await passos(execId)).toEqual([{ no_id: 'env', status: 'iniciado', saida: null, detalhe: null, mensagem_id: mensagemId }]);

    // 10 min depois (provedor_em recuado), ainda pendente sem externo_id: falha reenviável, passo erro.
    await amb.admin
      .from('automacao_passos')
      .update({ provedor_em: new Date(Date.now() - 11 * 60_000).toISOString() })
      .eq('id', passoId);
    await amb.admin.from('automacao_execucoes').update({ proximo_em: new Date(Date.now() - 1000).toISOString() }).eq('id', execId);
    await amb.worker().executarVolta();
    expect(amb.fake.enviosTexto).toEqual([]);
    const [fim] = await execucoes(id);
    expect(fim!.status).toBe('concluida');
    expect(await passos(execId)).toEqual([
      { no_id: 'env', status: 'erro', saida: 'padrao', detalhe: 'envio_sem_confirmacao', mensagem_id: mensagemId },
    ]);
    const { data: msg } = await amb.admin.from('mensagens').select('status, erro').eq('id', mensagemId).eq('conta_id', contaId).single();
    expect(msg!.status).toBe('falhou');
    expect(msg!.erro).toMatch(/sem confirmação/);
  });

  it('retomada: envio confirmado (eco) antes de 10 min fecha ok e não reenvia', async () => {
    const { contaId, id, execId, mensagemId } = await envioSemConfirmacao('saiu sim');
    await amb.worker().executarVolta();
    expect((await execucoes(id))[0]).toMatchObject({ status: 'ativa', no_atual: 'env' });

    // A confirmação chega (eco/status do webhook) e a checagem vence.
    expect((await amb.admin.rpc('confirmar_envio', { p_conta_id: contaId, p_mensagem_id: mensagemId, p_externo_id: 'EXT-ECO-1' })).error).toBeNull();
    await amb.admin.from('automacao_execucoes').update({ proximo_em: new Date(Date.now() - 1000).toISOString() }).eq('id', execId);
    await amb.worker().executarVolta();
    expect(amb.fake.enviosTexto).toEqual([]);
    expect((await execucoes(id))[0]!.status).toBe('concluida');
    expect(await passos(execId)).toEqual([{ no_id: 'env', status: 'ok', saida: 'padrao', detalhe: null, mensagem_id: mensagemId }]);
  });

  it('passo fechado e lease solto sem avançar: a volta seguinte segue pela saída gravada e não reenvia', async () => {
    const { admin, contaId, leadId } = await cenario();
    const { data: tag } = await amb.admin.from('tags').insert({ conta_id: contaId, nome: 'Depois', cor: 'azul' }).select('id').single();
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [envioTexto('só uma vez'), { id: 'tag', tipo: 'aplicar_tag', config: { tagId: tag!.id } }],
      [
        ['gatilho', 'padrao', 'env'],
        ['env', 'padrao', 'tag'],
      ],
    );
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    await amb.admin.rpc('automacoes_consumir_eventos', { p_limite: 100 });
    const { data: lote } = await amb.admin.rpc('automacoes_reivindicar', { p_limite: 50, p_lease_segundos: 120 });
    const exec = lote!.find((x) => x.automacao_id === id)!;
    const { data: inicio } = await amb.admin.rpc('automacao_iniciar_envio', {
      p_conta_id: contaId,
      p_execucao_id: exec.id,
      p_trava_token: exec.trava_token,
      p_no_id: 'env',
      p_tipo: 'texto',
      p_texto: 'só uma vez',
    });
    // Passo fechado (envio feito) e queda antes de avançar: o lease vence com a execução ainda no nó do envio.
    await amb.admin.rpc('automacao_registrar_passo', {
      p_execucao_id: exec.id,
      p_trava_token: exec.trava_token,
      p_no_id: 'env',
      p_no_tipo: 'enviar_mensagem',
      p_status: 'ok',
      p_saida: 'padrao',
      p_passo_id: inicio![0]!.passo_id!,
    });
    await amb.admin.from('automacao_execucoes').update({ trava_ate: new Date(Date.now() - 1000).toISOString() }).eq('id', exec.id);

    await amb.worker().executarVolta();
    expect(amb.fake.enviosTexto).toEqual([]);
    const [fim] = await execucoes(id);
    expect(fim).toMatchObject({ status: 'concluida', no_atual: 'tag' });
    expect((await passos(fim!.id)).map((p) => [p.no_id, p.status])).toEqual([
      ['env', 'ok'],
      ['tag', 'ok'],
    ]);
  });

  it('erro de rede depois de gravar o envio: a cópia da mídia fica, ultimo_erro é código curto e a retomada não reenvia', async () => {
    const { admin, contaId, leadId } = await cenario();
    const up = await amb
      .api(admin)
      .post('/api/automacoes/midia')
      .field('tipo', 'imagem')
      .attach('arquivo', Buffer.from('png'), { filename: 'f.png', contentType: 'image/png' });
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'env', tipo: 'enviar_mensagem', config: { tipo: 'imagem', texto: 'oferta', midia: up.body } }],
      [['gatilho', 'padrao', 'env']],
    );
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    // A transação grava, mas a resposta se perde.
    const w = workerInterceptado((nome, real) =>
      nome === 'automacao_iniciar_envio'
        ? Promise.resolve(real()).then(() => ({ data: null, error: { message: 'TypeError: fetch failed' } }))
        : null,
      { intervaloEnvioMs: 0 },
    );
    expect((await w.executarVolta()).erros).toBe(1);
    expect(amb.fake.enviosMidia).toEqual([]);
    const [exec] = await execucoes(id);
    expect(exec).toMatchObject({ status: 'ativa', ultimo_erro: 'banco:desconhecido', tentativas: 1 });
    const { data: msg } = await amb.admin.from('mensagens').select('midia_path').eq('conta_id', contaId).eq('origem', 'automacao').single();
    const { data: existe } = await amb.admin.storage.from('midias').exists(msg!.midia_path!);
    expect(existe).toBe(true);

    await amb.admin.from('automacao_execucoes').update({ proximo_em: new Date(Date.now() - 1000).toISOString() }).eq('id', exec!.id);
    await amb.worker().executarVolta();
    expect(amb.fake.enviosMidia).toEqual([]);
    const [fim] = await execucoes(id);
    expect(fim!.status).toBe('concluida');
    expect((await passos(fim!.id))[0]).toMatchObject({ status: 'erro', detalhe: 'envio_interrompido' });
  });

  it('falha ao consumir eventos não impede o worker de rodar as execuções vencidas', async () => {
    const { admin, leadId } = await cenario();
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'esp', tipo: 'esperar_tempo', config: { quantidade: 1, unidade: 'minutos' } }, envioTexto('depois')],
      [
        ['gatilho', 'padrao', 'esp'],
        ['esp', 'padrao', 'env'],
      ],
    );
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    await amb.worker().executarVolta();
    const [exec] = await execucoes(id);
    await vencerEspera(exec!.id);
    const w = workerInterceptado((nome) =>
      nome === 'automacoes_consumir_eventos' ? Promise.resolve({ data: null, error: { code: '57014', message: 'timeout' } }) : null,
    );
    const volta = await w.executarVolta();
    expect(volta).toMatchObject({ eventos: 0, execucoes: 1, erros: 0 });
    expect((await execucoes(id))[0]!.status).toBe('concluida');
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['depois']);
  });

  it('disparo manual e parar: quem vê o lead dispara e para; quem não vê recebe 404', async () => {
    const { admin, contaId, conexao, conversa, leadId } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const semAcesso = await amb.criarMembro(contaId, 'Atendente');
    const outra = await amb.criarConta();
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'esp', tipo: 'esperar_tempo', config: { quantidade: 10, unidade: 'minutos' } }],
      [['gatilho', 'padrao', 'esp']],
    );
    const naoManual = await publicarFluxo(admin, { tipo: 'lead_novo' }, [], []);

    const url = `/api/leads/${leadId}/automacoes/${id}/disparar`;
    expect((await amb.api(semAcesso).post(url).send({})).status).toBe(404);
    expect((await amb.api(outra.admin).post(url).send({})).status).toBe(404);
    expect((await amb.api(atendente).post(`/api/leads/${leadId}/automacoes/${naoManual}/disparar`).send({})).status).toBe(422);
    expect((await amb.api(atendente).post(`/api/leads/${leadId}/automacoes/${randomUUID()}/disparar`).send({})).status).toBe(404);
    expect((await amb.api(atendente).post(url).send({ conversaId: randomUUID() })).status).toBe(404);
    const r = await amb.api(atendente).post(url).send({ conversaId: conversa.id });
    expect(r.status).toBe(202);
    expect(typeof r.body.eventoId).toBe('number');
    // Disparo repetido antes de o worker consumir o primeiro: 409.
    const repetido = await amb.api(atendente).post(url).send({ conversaId: conversa.id });
    expect(repetido.status).toBe(409);
    expect(repetido.body.erro.codigo).toBe('execucao_ativa');

    await amb.worker().executarVolta();
    const [exec] = await execucoes(id);
    expect(exec).toMatchObject({ status: 'esperando', conversa_id: conversa.id, disparado_por: atendente.id });

    // Com a execução ativa: 409.
    expect((await amb.api(atendente).post(url).send({ conversaId: conversa.id })).status).toBe(409);

    const parar = `/api/automacao-execucoes/${exec!.id}/parar`;
    expect((await amb.api(semAcesso).post(parar)).status).toBe(404);
    expect((await amb.api(outra.admin).post(parar)).status).toBe(404);
    const p = await amb.api(atendente).post(parar);
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ status: 'cancelada', motivo_fim: 'parada por Membro Teste' });
    expect(p.body).not.toHaveProperty('trava_token');
    expect(p.body).not.toHaveProperty('trava_ate');
    expect((await amb.api(atendente).post(parar)).status).toBe(409);

    // Fluxo pausado não dispara.
    await amb.api(admin).post(`/api/automacoes/${id}/pausar`);
    const pausada = await amb.api(atendente).post(url).send({});
    expect(pausada.status).toBe(409);
    expect(pausada.body.erro.codigo).toBe('automacao_inativa');
  });

  it('horário comercial fechado adia o envio até a próxima abertura', async () => {
    const { admin, leadId } = await cenario();
    // Uma faixa num dia que não é hoje em São Paulo (UTC-3): agora está fechado.
    const hojeSp = new Date(Date.now() - 3 * 3_600_000).getUTCDay();
    const dia = (hojeSp + 2) % 7;
    expect((await amb.api(admin).put('/api/horario-comercial').send({ faixas: [{ diaSemana: dia, inicio: '09:00', fim: '10:00' }] })).status).toBe(200);

    const id = await publicarFluxo(admin, { tipo: 'manual' }, [envioTexto('em horário')], [['gatilho', 'padrao', 'env']]);
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    await amb.worker().executarVolta();

    expect(amb.fake.enviosTexto).toEqual([]);
    const [exec] = await execucoes(id);
    expect(exec).toMatchObject({ status: 'ativa', no_atual: 'env', trava_token: null });
    const proximo = new Date(exec!.proximo_em!);
    expect(proximo.getTime()).toBeGreaterThan(Date.now() + 24 * 3_600_000);
    expect(proximo.getUTCHours()).toBe(12); // 09:00 em São Paulo
    const [p] = await passos(exec!.id);
    expect(p).toMatchObject({ no_id: 'env', status: 'adiado' });
  });

  it('falha no envio vira passo erro e a execução segue; o atendente reenvia a mensagem de automação', async () => {
    const { admin, contaId, leadId, conexao } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const { data: tag } = await amb.admin.from('tags').insert({ conta_id: contaId, nome: 'Seguiu', cor: 'azul' }).select('id').single();
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [envioTexto('vai falhar'), { id: 'tag', tipo: 'aplicar_tag', config: { tagId: tag!.id } }],
      [
        ['gatilho', 'padrao', 'env'],
        ['env', 'padrao', 'tag'],
      ],
    );
    amb.fake.falharEnvio = true;
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    await amb.worker().executarVolta();
    const [exec] = await execucoes(id);
    expect(exec!.status).toBe('concluida');
    const ps = await passos(exec!.id);
    expect(ps.map((p) => [p.no_id, p.status])).toEqual([
      ['env', 'erro'],
      ['tag', 'ok'],
    ]);

    amb.fake.falharEnvio = false;
    const re = await amb.api(atendente).post(`/api/mensagens/${ps[0]!.mensagem_id}/reenviar`);
    expect(re.status).toBe(200);
    expect(re.body).toMatchObject({ status: 'enviada', origem: 'automacao' });
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['vai falhar']);
  });

  it('conexão desconectada: o nó de envio termina em erro e a execução segue', async () => {
    const { admin, leadId, conexao } = await cenario();
    await amb.admin.from('conexoes').update({ status: 'desconectado' }).eq('id', conexao.id);
    const id = await publicarFluxo(admin, { tipo: 'manual' }, [envioTexto('x')], [['gatilho', 'padrao', 'env']]);
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    await amb.worker().executarVolta();
    const [exec] = await execucoes(id);
    expect(exec!.status).toBe('concluida');
    expect((await passos(exec!.id))[0]).toMatchObject({ status: 'erro', detalhe: 'conexao_desconectada' });
    expect(amb.fake.enviosTexto).toEqual([]);
  });

  it('imagem do fluxo é copiada para a pasta da conversa e enviada', async () => {
    const { admin, contaId, conversa, leadId } = await cenario();
    const up = await amb
      .api(admin)
      .post('/api/automacoes/midia')
      .field('tipo', 'imagem')
      .attach('arquivo', Buffer.from('png-do-fluxo'), { filename: 'oferta.png', contentType: 'image/png' });
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'env', tipo: 'enviar_mensagem', config: { tipo: 'imagem', texto: 'Para {{nome}}', midia: up.body } }],
      [['gatilho', 'padrao', 'env']],
    );
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    await amb.worker().executarVolta();

    expect(amb.fake.enviosMidia).toHaveLength(1);
    expect(amb.fake.enviosMidia[0]!.midia).toMatchObject({ tipo: 'imagem', mime: 'image/png', nomeArquivo: 'oferta.png', legenda: 'Para Cliente Teste' });
    expect(Buffer.from(amb.fake.enviosMidia[0]!.midia.base64, 'base64').toString()).toBe('png-do-fluxo');
    const { data: msg } = await amb.admin.from('mensagens').select('midia_path, origem').eq('conta_id', contaId).eq('origem', 'automacao').single();
    expect(msg!.midia_path).toMatch(new RegExp(`^${contaId}/${conversa.id}/[0-9a-f-]{36}\\.png$`));
    expect(msg!.midia_path).not.toBe(up.body.path);
  });

  it('referência quebrada: ação segue com erro e marca revisão; condição termina em erro', async () => {
    const { admin, contaId, leadId } = await cenario();
    const { data: tag } = await amb.admin.from('tags').insert({ conta_id: contaId, nome: 'Temporária', cor: 'cinza' }).select('id').single();
    const acao = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'tag', tipo: 'aplicar_tag', config: { tagId: tag!.id } }, envioTexto('seguiu')],
      [
        ['gatilho', 'padrao', 'tag'],
        ['tag', 'padrao', 'env'],
      ],
    );
    const cond = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'cond', tipo: 'condicao', config: { teste: 'tem_tag', tagId: tag!.id } }, envioTexto('não chega')],
      [
        ['gatilho', 'padrao', 'cond'],
        ['cond', 'sim', 'env'],
      ],
    );
    await amb.admin.from('tags').delete().eq('id', tag!.id);
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${acao}/disparar`).send({});
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${cond}/disparar`).send({});
    await amb.worker().executarVolta();

    const [e1] = await execucoes(acao);
    expect(e1!.status).toBe('concluida');
    expect((await passos(e1!.id)).map((p) => [p.no_id, p.status, p.detalhe])).toEqual([
      ['tag', 'erro', 'tag_inexistente'],
      ['env', 'ok', null],
    ]);
    const [e2] = await execucoes(cond);
    expect(e2).toMatchObject({ status: 'erro', motivo_fim: 'referencia_quebrada' });
    const { data: fluxos } = await amb.admin.from('automacoes').select('id, precisa_revisao').in('id', [acao, cond]);
    expect(fluxos!.every((f) => f.precisa_revisao)).toBe(true);
  });

  it('worker: o laço roda as voltas sozinho', async () => {
    const { admin, leadId } = await cenario();
    const id = await publicarFluxo(admin, { tipo: 'manual' }, [envioTexto('pelo laço')], [['gatilho', 'padrao', 'env']]);
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    const worker = amb.worker({ intervaloMs: 50 });
    worker.iniciar();
    try {
      await vi.waitFor(async () => expect((await execucoes(id))[0]?.status).toBe('concluida'), { timeout: 10_000, interval: 100 });
    } finally {
      expect(await worker.parar(5000)).toBe(true);
    }
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['pelo laço']);
  });

  it('worker: parar() devolve já o lease das não iniciadas, espera o envio em andamento, não começa volta nova e estoura com false', async () => {
    const { admin, leadId } = await cenario();
    const id1 = await publicarFluxo(admin, { tipo: 'manual' }, [envioTexto('primeiro')], [['gatilho', 'padrao', 'env']]);
    const id2 = await publicarFluxo(admin, { tipo: 'manual' }, [envioTexto('segundo')], [['gatilho', 'padrao', 'env']]);
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id1}/disparar`).send({});
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id2}/disparar`).send({});

    // O provedor segura o envio até ser liberado.
    let liberar = () => {};
    let avisarEntrada = () => {};
    const segurarEnvio = () => {
      const segura = new Promise<void>((r) => (liberar = r));
      const entrou = new Promise<void>((r) => (avisarEntrada = r));
      amb.fake.antesDeConfirmar = async () => {
        avisarEntrada();
        await segura;
      };
      return entrou;
    };
    const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

    let entrou = segurarEnvio();
    const worker = amb.worker({ intervaloMs: 20, concorrencia: 1, intervaloEnvioMs: 0 });
    worker.iniciar();
    await entrou;

    let resolveu = false;
    const parou = worker.parar(5000).then((r) => {
      resolveu = true;
      return r;
    });
    await esperar(200);
    expect(resolveu).toBe(false); // ainda segurando o envio
    // A não iniciada já voltou para a fila, sem esperar o envio em andamento terminar.
    expect((await execucoes(id2))[0]).toMatchObject({ status: 'ativa', trava_token: null, trava_ate: null, tentativas: 0 });
    liberar();
    expect(await parou).toBe(true);

    const [e1] = await execucoes(id1);
    const [e2] = await execucoes(id2);
    expect(e1!.status).toBe('concluida');
    // A segunda foi reivindicada na mesma volta, mas não começou: lease devolvido, sem passo.
    expect(e2).toMatchObject({ status: 'ativa', trava_token: null, trava_ate: null, tentativas: 0 });
    expect(await passos(e2!.id)).toEqual([]);
    // Nenhuma volta nova depois de parar.
    await esperar(200);
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['primeiro']);
    expect(await passos(e2!.id)).toEqual([]);

    // Estouro: o envio segurado passa do prazo de parar() → false.
    entrou = segurarEnvio();
    const w2 = amb.worker({ intervaloMs: 20, concorrencia: 1, intervaloEnvioMs: 0 });
    w2.iniciar();
    await entrou;
    expect(await w2.parar(50)).toBe(false);
    liberar();
    await vi.waitFor(async () => expect((await execucoes(id2))[0]?.status).toBe('concluida'), { timeout: 5000, interval: 50 });
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['primeiro', 'segundo']);
  });

  it('esperar resposta: mensagem atrasada (horário antigo do WhatsApp) que chega depois do início conta como resposta', async () => {
    const { admin, conexao, leadId } = await cenario();
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'esp', tipo: 'esperar_resposta', config: { quantidade: 1, unidade: 'horas' } }, envioTexto('obrigado por responder')],
      [
        ['gatilho', 'padrao', 'esp'],
        ['esp', 'respondeu', 'env'],
      ],
    );
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    const worker = amb.worker();
    await worker.executarVolta();
    const [exec] = await execucoes(id);
    expect(exec).toMatchObject({ status: 'esperando', no_atual: 'esp' });
    expect(typeof (exec!.esperando as { desde_evento?: unknown }).desde_evento).toBe('number');

    const { error } = await amb.admin.rpc('registrar_mensagem_recebida', {
      p_conexao_id: conexao.id,
      p_telefone: TELEFONE,
      p_nome: 'Cliente Teste',
      p_externo_id: `ATRASADA-${randomUUID()}`,
      p_from_me: false,
      p_tipo: 'texto',
      p_texto: 'respondi agora, mas o horário é antigo',
      p_criado_em: new Date(Date.now() - 3_600_000).toISOString(),
    });
    expect(error).toBeNull();
    await worker.executarVolta();
    const [fim] = await execucoes(id);
    expect(fim!.status).toBe('concluida');
    expect((await passos(fim!.id)).map((p) => [p.no_id, p.saida])).toEqual([
      ['esp', 'respondeu'],
      ['env', 'padrao'],
    ]);
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['obrigado por responder']);
  });

  it('lead entrou em Ganho → mensagem de pós-venda é enviada (etapaFinal não cancela esse gatilho)', async () => {
    const { admin, leadId, etapas } = await cenario();
    const ganho = etapas.find((e) => e.tipo === 'ganho')!;
    const id = await publicarFluxo(
      admin,
      { tipo: 'lead_entrou_etapa', etapaId: ganho.id },
      [envioTexto('Obrigado pela compra, {{primeiro_nome}}!')],
      [['gatilho', 'padrao', 'env']],
    );
    expect((await amb.moverNegocioDoLead(admin, leadId, ganho.id)).status).toBe(200);
    await amb.worker().executarVolta();
    const [exec] = await execucoes(id);
    expect(exec).toMatchObject({ status: 'concluida' });
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['Obrigado pela compra, Cliente!']);
  });

  it('pausar e ativar pela API congelam e devolvem as execuções em andamento', async () => {
    const { admin, leadId } = await cenario();
    const id = await publicarFluxo(
      admin,
      { tipo: 'manual' },
      [{ id: 'esp', tipo: 'esperar_tempo', config: { quantidade: 10, unidade: 'minutos' } }],
      [['gatilho', 'padrao', 'esp']],
    );
    await amb.api(admin).post(`/api/leads/${leadId}/automacoes/${id}/disparar`).send({});
    await amb.worker().executarVolta();
    expect((await amb.api(admin).post(`/api/automacoes/${id}/pausar`)).body.status).toBe('pausada');
    expect((await execucoes(id))[0]!.pausada).toBe(true);
    expect((await amb.api(admin).post(`/api/automacoes/${id}/ativar`)).body.status).toBe('ativa');
    expect((await execucoes(id))[0]!.pausada).toBe(false);
  });

  it('disparo manual tem limite próprio por usuário (429)', async () => {
    await amb.limpar();
    amb = new Ambiente({ limites: { disparosPorMinutoUsuario: 2 } });
    const { admin, leadId } = await cenario();
    const id = await publicarFluxo(admin, { tipo: 'manual' }, [], []);
    const url = `/api/leads/${leadId}/automacoes/${id}/disparar`;
    for (let i = 0; i < 2; i++) {
      expect((await amb.api(admin).post(url).send({})).status).toBe(202);
      await amb.admin.rpc('automacoes_consumir_eventos', { p_limite: 100 });
    }
    const r = await amb.api(admin).post(url).send({});
    expect(r.status).toBe(429);
    expect(r.body.erro.codigo).toBe('muitas_requisicoes');
  });
});
