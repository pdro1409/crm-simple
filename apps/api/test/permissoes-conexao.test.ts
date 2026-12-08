import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const NUMERO = '5511987654321';

describe('permissões por número (conexão)', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  async function definirAcesso(
    contaId: string,
    usuario: Usuario,
    conexaoId: string,
    flags: { ver_todas?: boolean; iniciar_conversa?: boolean; transferir?: boolean },
  ) {
    const { error } = await amb.admin
      .from('usuario_conexoes')
      .upsert({ conta_id: contaId, usuario_id: usuario.id, conexao_id: conexaoId, ...flags });
    if (error) throw error;
  }

  /** Conta com uma conexão, uma conversa atribuída a um atendente "dono" e um atendente comum. */
  async function cenario() {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    const { data: conversa } = await amb.admin.from('conversas').select('id, lead_id').eq('conta_id', contaId).single();
    const dono = await amb.criarMembro(contaId, 'atendente', [conexao.id]);
    await amb.admin.from('conversas').update({ responsavel_id: dono.id }).eq('id', conversa!.id);
    const outro = await amb.criarMembro(contaId, 'atendente', [conexao.id]);
    return { admin, contaId, funil, webhook, conexao, conversa: conversa!, dono, outro };
  }

  it('ver_todas: sem ele, a conversa de outro é invisível (API e RLS); com ele, vê conversa, lead e mensagens', async () => {
    const { contaId, conexao, conversa, outro } = await cenario();
    expect((await amb.api(outro).post(`/api/conversas/${conversa.id}/lida`)).status).toBe(404);
    expect((await amb.api(outro).patch(`/api/leads/${conversa.lead_id}`).send({ nome: 'X' })).status).toBe(404);

    await definirAcesso(contaId, outro, conexao.id, { ver_todas: true });
    expect((await amb.api(outro).post(`/api/conversas/${conversa.id}/lida`)).status).toBe(204);
    expect((await amb.api(outro).patch(`/api/leads/${conversa.lead_id}`).send({ nome: 'Novo nome' })).status).toBe(200);

    // RLS com o JWT do atendente.
    const cliente = amb.clienteDe(outro);
    expect((await cliente.from('conversas').select('id')).data).toEqual([{ id: conversa.id }]);
    expect((await cliente.from('leads').select('id')).data).toEqual([{ id: conversa.lead_id }]);
    expect((await cliente.from('mensagens').select('id')).data).toHaveLength(1);
  });

  it('transferir: o responsável e quem tem transferir passam a conversa; sem permissão → 403', async () => {
    const { contaId, conexao, conversa, dono, outro } = await cenario();
    const terceiro = await amb.criarMembro(contaId, 'atendente', [conexao.id]);
    // Vê (ver_todas), mas não pode transferir.
    await definirAcesso(contaId, outro, conexao.id, { ver_todas: true });
    const negado = await amb.api(outro).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: terceiro.id });
    expect(negado.status).toBe(403);

    await definirAcesso(contaId, outro, conexao.id, { ver_todas: true, transferir: true });
    const t = await amb.api(outro).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: terceiro.id });
    expect(t.status).toBe(200);
    expect(t.body.responsavel_id).toBe(terceiro.id);

    // O responsável atual sempre pode; destino sem linha na conexão → 422.
    const semLinha = await amb.criarMembro(contaId, 'atendente');
    const r = await amb.api(terceiro).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: semLinha.id });
    expect(r.status).toBe(422);
    const volta = await amb.api(terceiro).post(`/api/conversas/${conversa.id}/transferir`).send({ usuarioId: dono.id });
    expect(volta.status).toBe(200);
  });

  it('iniciar conversa: permitido, idempotente, 403 sem permissão, 409 desconectada', async () => {
    const { admin, contaId, funil, conversa, outro } = await cenario();
    // Segundo número, onde o lead ainda não tem conversa.
    const { conexao: segunda } = await amb.criarConexao(admin, funil.id);
    // outro vê o lead (conversa sem responsável na primeira conexão).
    await amb.admin.from('conversas').update({ responsavel_id: null }).eq('id', conversa.id);
    const rota = `/api/leads/${conversa.lead_id}/conversas`;

    // A linha criada com a conexão é o perfil Atendente: sem iniciar_conversa.
    const negado = await amb.api(outro).post(rota).send({ conexaoId: segunda.id });
    expect(negado.status).toBe(403);

    await definirAcesso(contaId, outro, segunda.id, { iniciar_conversa: true });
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
    const semLinha = await amb.criarMembro(contaId, 'atendente');
    expect((await amb.api(semLinha).post(rota).send({ conexaoId: segunda.id })).status).toBe(404);
  });

  it('iniciar conversa: lead já conversa pelo número com outra pessoa → 409 conversa_de_outro, sem id', async () => {
    const { admin, contaId, funil, conexao, conversa, outro } = await cenario();
    // outro vê o lead por uma conversa sem responsável num segundo número.
    const { conexao: segunda, webhook: webhook2 } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook2, mensagemTexto(NUMERO, 'oi pelo segundo'));
    await definirAcesso(contaId, outro, segunda.id, {});
    // Pode iniciar pelo primeiro número, mas não tem ver_todas: a conversa de lá é do dono.
    await definirAcesso(contaId, outro, conexao.id, { iniciar_conversa: true, ver_todas: false });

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

  it('PUT /api/conexoes/:id/usuarios grava perfis; formato antigo vira Atendente; só admin', async () => {
    const { admin, contaId, conexao, dono, outro } = await cenario();
    const r = await amb
      .api(admin)
      .put(`/api/conexoes/${conexao.id}/usuarios`)
      .send({
        usuarios: [
          { usuarioId: dono.id, verTodas: false, iniciarConversa: false, transferir: false },
          { usuarioId: outro.id, verTodas: true, iniciarConversa: true, transferir: true },
        ],
      });
    expect(r.status).toBe(200);
    const linhas = async () =>
      (
        await amb.admin
          .from('usuario_conexoes')
          .select('usuario_id, ver_todas, iniciar_conversa, transferir')
          .eq('conexao_id', conexao.id)
      ).data ?? [];
    expect(await linhas()).toEqual(
      expect.arrayContaining([
        { usuario_id: dono.id, ver_todas: false, iniciar_conversa: false, transferir: false },
        { usuario_id: outro.id, ver_todas: true, iniciar_conversa: true, transferir: true },
      ]),
    );
    // Admin (criador) saiu da lista: a lista substitui as linhas da conexão.
    expect(await linhas()).toHaveLength(2);

    const antigo = await amb.api(admin).put(`/api/conexoes/${conexao.id}/usuarios`).send({ usuarioIds: [outro.id] });
    expect(antigo.status).toBe(200);
    expect(await linhas()).toEqual([{ usuario_id: outro.id, ver_todas: false, iniciar_conversa: false, transferir: false }]);

    const alheio = await amb.criarConta();
    const invalido = await amb
      .api(admin)
      .put(`/api/conexoes/${conexao.id}/usuarios`)
      .send({ usuarios: [{ usuarioId: alheio.admin.id, verTodas: false, iniciarConversa: false, transferir: false }] });
    expect(invalido.status).toBe(422);
    expect((await amb.api(outro).put(`/api/conexoes/${conexao.id}/usuarios`).send({ usuarioIds: [] })).status).toBe(403);
    void contaId;
  });

  it('GET /api/eu/permissoes: atendente recebe as próprias linhas; admin, todas as conexões com tudo', async () => {
    const { admin, contaId, funil, conexao, outro } = await cenario();
    const { conexao: segunda } = await amb.criarConexao(admin, funil.id);
    await definirAcesso(contaId, outro, segunda.id, { iniciar_conversa: true, transferir: true });

    const at = await amb.api(outro).get('/api/eu/permissoes');
    expect(at.status).toBe(200);
    expect(at.body).toEqual(
      expect.arrayContaining([
        { conexaoId: conexao.id, verTodas: false, iniciarConversa: false, transferir: false },
        { conexaoId: segunda.id, verTodas: false, iniciarConversa: true, transferir: true },
      ]),
    );
    expect(at.body).toHaveLength(2);

    const ad = await amb.api(admin).get('/api/eu/permissoes');
    expect(ad.body).toEqual([
      { conexaoId: conexao.id, verTodas: true, iniciarConversa: true, transferir: true },
      { conexaoId: segunda.id, verTodas: true, iniciarConversa: true, transferir: true },
    ]);
  });
});
