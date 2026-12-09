import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const NUMERO = '5511987654321';

describe('permissões por número (conexão) + cargo', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  /** Cargo novo com as chaves do Atendente mais as extras, atribuído ao usuário. */
  async function darChaves(contaId: string, usuario: Usuario, extras: string[]) {
    const base = ['mensagens.ver', 'mensagens.enviar', 'funil.ver', 'funil.mover', 'leads.ver', 'leads.editar'];
    const cargoId = await amb.criarCargo(contaId, `Atendente + ${randomUUID().slice(0, 8)}`, [
      ...base,
      ...extras,
    ]);
    const { error } = await amb.admin.from('membros').update({ cargo_id: cargoId }).eq('usuario_id', usuario.id);
    if (error) throw error;
    return cargoId;
  }

  /** Conta com uma conexão, uma conversa atribuída a um atendente "dono" e um atendente comum. */
  async function cenario() {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    const { data: conversa } = await amb.admin.from('conversas').select('id, lead_id').eq('conta_id', contaId).single();
    const dono = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    await amb.admin.from('conversas').update({ responsavel_id: dono.id }).eq('id', conversa!.id);
    const outro = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    return { admin, contaId, funil, webhook, conexao, conversa: conversa!, dono, outro };
  }

  it('conversas.ver_todas: sem ela, a conversa de outro é invisível (API e RLS); com ela, vê conversa, lead e mensagens', async () => {
    const { contaId, conversa, outro } = await cenario();
    expect((await amb.api(outro).post(`/api/conversas/${conversa.id}/lida`)).status).toBe(404);
    expect((await amb.api(outro).patch(`/api/leads/${conversa.lead_id}`).send({ nome: 'X' })).status).toBe(404);
    expect((await amb.clienteDe(outro).from('conversas').select('id')).data).toEqual([]);

    await darChaves(contaId, outro, ['conversas.ver_todas']);
    expect((await amb.api(outro).post(`/api/conversas/${conversa.id}/lida`)).status).toBe(204);
    expect((await amb.api(outro).patch(`/api/leads/${conversa.lead_id}`).send({ nome: 'Novo nome' })).status).toBe(200);

    // RLS com o JWT do atendente.
    const cliente = amb.clienteDe(outro);
    expect((await cliente.from('conversas').select('id')).data).toEqual([{ id: conversa.id }]);
    expect((await cliente.from('leads').select('id')).data).toEqual([{ id: conversa.lead_id }]);
    expect((await cliente.from('mensagens').select('id')).data).toHaveLength(1);
  });

  it('a chave sem o número não basta: ver_todas só vale nos números da pessoa', async () => {
    const { contaId, conexao, conversa, outro } = await cenario();
    await darChaves(contaId, outro, ['conversas.ver_todas']);
    await amb.admin.from('usuario_conexoes').delete().eq('usuario_id', outro.id).eq('conexao_id', conexao.id);
    expect((await amb.api(outro).post(`/api/conversas/${conversa.id}/lida`)).status).toBe(404);
  });

  it('transferir: o responsável e quem tem conversas.transferir passam a conversa; sem permissão → 403', async () => {
    const { contaId, conexao, conversa, dono, outro } = await cenario();
    const terceiro = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    // Vê (ver_todas), mas não pode transferir.
    await darChaves(contaId, outro, ['conversas.ver_todas']);
    const negado = await amb.api(outro).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: terceiro.id });
    expect(negado.status).toBe(403);

    await darChaves(contaId, outro, ['conversas.ver_todas', 'conversas.transferir']);
    const t = await amb.api(outro).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: terceiro.id });
    expect(t.status).toBe(200);
    expect(t.body.responsavel_id).toBe(terceiro.id);

    // O responsável atual sempre pode; destino sem o número → 422.
    const semLinha = await amb.criarMembro(contaId, 'Atendente');
    const r = await amb.api(terceiro).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: semLinha.id });
    expect(r.status).toBe(422);
    expect(r.body.erro.codigo).toBe('usuario_sem_acesso');

    // Destino com o número, mas cargo sem mensagens.ver → 422.
    const soFunil = await amb.criarCargo(contaId, 'Só funil', ['funil.ver', 'funil.mover']);
    const semMensagens = await amb.criarMembro(contaId, soFunil, [conexao.id]);
    const r2 = await amb.api(terceiro).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: semMensagens.id });
    expect(r2.status).toBe(422);
    expect(r2.body.erro.codigo).toBe('usuario_sem_acesso');

    // Destino com acesso total, mesmo sem o número → 200.
    const outroAdmin = await amb.criarMembro(contaId, 'Administrador');
    const r3 = await amb.api(terceiro).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: outroAdmin.id });
    expect(r3.status).toBe(200);
    expect(r3.body.responsavel_id).toBe(outroAdmin.id);

    // Responsável cujo cargo não tem mensagens.ver (só funil) não transfere → 403.
    await amb.admin.from('conversas').update({ responsavel_id: semMensagens.id }).eq('id', conversa.id);
    const soFunilResp = await amb.api(semMensagens).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: dono.id });
    expect(soFunilResp.status).toBe(403);

    const volta = await amb.api(outroAdmin).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: dono.id });
    expect(volta.status).toBe(200);
  });

  it('iniciar conversa: conversas.iniciar + número; idempotente; 403 sem permissão; 409 desconectada', async () => {
    const { admin, contaId, funil, conversa, outro } = await cenario();
    // Segundo número, onde o lead ainda não tem conversa (outro recebe a linha ao criar a conexão).
    const { conexao: segunda } = await amb.criarConexao(admin, funil.id);
    // outro vê o lead (conversa sem responsável na primeira conexão).
    await amb.admin.from('conversas').update({ responsavel_id: null }).eq('id', conversa.id);
    const rota = `/api/leads/${conversa.lead_id}/conversas`;

    // Cargo Atendente: sem conversas.iniciar.
    const negado = await amb.api(outro).post(rota).send({ conexaoId: segunda.id });
    expect(negado.status).toBe(403);

    // Com a chave, mas sem o número → 403.
    await darChaves(contaId, outro, ['conversas.iniciar']);
    await amb.admin.from('usuario_conexoes').delete().eq('usuario_id', outro.id).eq('conexao_id', segunda.id);
    expect((await amb.api(outro).post(rota).send({ conexaoId: segunda.id })).status).toBe(403);
    await amb.admin.from('usuario_conexoes').insert({ conta_id: contaId, usuario_id: outro.id, conexao_id: segunda.id });

    const r = await amb.api(outro).post(rota).send({ conexaoId: segunda.id });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({ conversaId: expect.any(String), criada: true });
    const { data: nova } = await amb.admin.from('conversas').select('*').eq('id', r.body.conversaId).single();
    expect(nova).toMatchObject({ lead_id: conversa.lead_id, conexao_id: segunda.id, responsavel_id: outro.id });

    const de2 = await amb.api(outro).post(rota).send({ conexaoId: segunda.id });
    expect(de2.status).toBe(200);
    expect(de2.body).toEqual({ conversaId: r.body.conversaId, criada: false });

    // Primeira mensagem na conversa criada.
    const envio = await amb.api(outro).post(`/api/conversas/${r.body.conversaId}/mensagens`).send({ texto: 'olá' });
    expect(envio.status).toBe(201);

    await amb.admin.from('conexoes').update({ status: 'desconectado' }).eq('id', segunda.id);
    const desc = await amb.api(admin).post(rota).send({ conexaoId: segunda.id });
    expect(desc.status).toBe(409);
    expect(desc.body.erro).toEqual({ codigo: 'conexao_desconectada', mensagem: 'O número está desconectado.' });

    // Conexão de outra conta → 404; lead invisível → 404.
    const alheia = await amb.criarConta();
    const { conexao: deFora } = await amb.criarConexao(alheia.admin, alheia.funil.id);
    expect((await amb.api(admin).post(rota).send({ conexaoId: deFora.id })).status).toBe(404);
    const semLinha = await amb.criarMembro(contaId, await amb.criarCargo(contaId, 'Inicia', ['mensagens.ver', 'conversas.iniciar']));
    expect((await amb.api(semLinha).post(rota).send({ conexaoId: segunda.id })).status).toBe(404);
  });

  it('iniciar conversa: lead já conversa pelo número com outra pessoa → 409 conversa_de_outro, sem id', async () => {
    const { admin, contaId, funil, conexao, conversa, outro } = await cenario();
    // outro vê o lead por uma conversa sem responsável num segundo número.
    const { webhook: webhook2 } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook2, mensagemTexto(NUMERO, 'oi pelo segundo'));
    // Pode iniciar, mas não tem ver_todas: a conversa do primeiro número é do dono.
    await darChaves(contaId, outro, ['conversas.iniciar']);

    const r = await amb.api(outro).post(`/api/leads/${conversa.lead_id}/conversas`).send({ conexaoId: conexao.id });
    expect(r.status).toBe(409);
    expect(r.body.erro.codigo).toBe('conversa_de_outro');
    expect(JSON.stringify(r.body)).not.toContain(conversa.id);
    expect(r.body.conversaId).toBeUndefined();
  });

  it('iniciar conversa: rate limit por usuário → 429', async () => {
    const outroAmb = new Ambiente({ limites: { iniciarConversaPorMinuto: 1 } });
    try {
      const { admin, contaId, funil } = await outroAmb.criarConta();
      const { webhook, conexao } = await outroAmb.criarConexao(admin, funil.id);
      await outroAmb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
      const { data: lead } = await outroAmb.admin.from('leads').select('id').eq('conta_id', contaId).single();
      const rota = `/api/leads/${lead!.id}/conversas`;
      expect((await outroAmb.api(admin).post(rota).send({ conexaoId: conexao.id })).status).toBe(200);
      expect((await outroAmb.api(admin).post(rota).send({ conexaoId: conexao.id })).status).toBe(429);
    } finally {
      await outroAmb.limpar();
    }
  });

  it('PUT /api/conexoes/:id/usuarios grava só a lista; exige conexoes.gerenciar', async () => {
    const { admin, contaId, conexao, dono, outro } = await cenario();
    const r = await amb.api(admin).put(`/api/conexoes/${conexao.id}/usuarios`).send({ usuarioIds: [dono.id, outro.id, dono.id] });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ usuarioIds: [dono.id, outro.id] });
    const linhas = async () =>
      ((await amb.admin.from('usuario_conexoes').select('usuario_id').eq('conexao_id', conexao.id)).data ?? [])
        .map((l) => l.usuario_id)
        .sort();
    // Admin (criador) saiu da lista: a lista substitui as linhas da conexão.
    expect(await linhas()).toEqual([dono.id, outro.id].sort());

    // Formato antigo (com flags por usuário) não existe mais.
    const antigo = await amb
      .api(admin)
      .put(`/api/conexoes/${conexao.id}/usuarios`)
      .send({ usuarios: [{ usuarioId: outro.id, verTodas: true, iniciarConversa: true, transferir: true }] });
    expect(antigo.status).toBe(422);

    const alheio = await amb.criarConta();
    const invalido = await amb.api(admin).put(`/api/conexoes/${conexao.id}/usuarios`).send({ usuarioIds: [alheio.admin.id] });
    expect(invalido.status).toBe(422);
    expect((await amb.api(outro).put(`/api/conexoes/${conexao.id}/usuarios`).send({ usuarioIds: [] })).status).toBe(403);

    // Cargo com conexoes.gerenciar pode.
    const gestor = await amb.criarMembro(contaId, await amb.criarCargo(contaId, 'Gestor de números', ['conexoes.gerenciar']));
    const g = await amb.api(gestor).put(`/api/conexoes/${conexao.id}/usuarios`).send({ usuarioIds: [outro.id] });
    expect(g.status).toBe(200);
    expect(await linhas()).toEqual([outro.id]);
  });

  it('GET /api/eu/permissoes: flags do cargo em cada número da pessoa; admin, todas as conexões com tudo', async () => {
    const { admin, contaId, funil, conexao, outro } = await cenario();
    const { conexao: segunda } = await amb.criarConexao(admin, funil.id);

    const at = await amb.api(outro).get('/api/eu/permissoes');
    expect(at.status).toBe(200);
    expect(at.body).toEqual([
      { conexaoId: conexao.id, verTodas: false, iniciarConversa: false, transferir: false },
      { conexaoId: segunda.id, verTodas: false, iniciarConversa: false, transferir: false },
    ]);

    await darChaves(contaId, outro, ['conversas.iniciar', 'conversas.transferir']);
    await amb.admin.from('usuario_conexoes').delete().eq('usuario_id', outro.id).eq('conexao_id', conexao.id);
    const at2 = await amb.api(outro).get('/api/eu/permissoes');
    expect(at2.body).toEqual([{ conexaoId: segunda.id, verTodas: false, iniciarConversa: true, transferir: true }]);

    const ad = await amb.api(admin).get('/api/eu/permissoes');
    expect(ad.body).toEqual([
      { conexaoId: conexao.id, verTodas: true, iniciarConversa: true, transferir: true },
      { conexaoId: segunda.id, verTodas: true, iniciarConversa: true, transferir: true },
    ]);
  });
});
