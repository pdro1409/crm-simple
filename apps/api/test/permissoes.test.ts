import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { CHAVES } from '../src/permissoes.js';
import { Ambiente, mensagemTexto } from './ambiente.js';

describe('autenticação, cargos e visibilidade', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  it('criar_conta cria conta, admin e funil padrão; usuário sem conta → 403; POST /api/contas não existe', async () => {
    const u = await amb.criarUsuario('dono');
    const semConta = await amb.api(u).get('/api/eu');
    expect(semConta.status).toBe(403);

    const { admin, contaId, funil } = await amb.criarConta();
    expect(funil.etapas.map((e) => [e.nome, e.posicao, e.tipo])).toEqual([
      ['Novo', 1, 'normal'],
      ['Em atendimento', 2, 'normal'],
      ['Ganho', 3, 'ganho'],
      ['Perdido', 4, 'perdido'],
    ]);
    const eu = await amb.api(admin).get('/api/eu');
    expect(eu.body).toEqual({
      usuarioId: admin.id,
      contaId,
      nome: 'Admin Teste',
      cargo: { id: await amb.cargoId(contaId, 'Administrador'), nome: 'Administrador', acessoTotal: true },
      permissoes: [...CHAVES],
      alcance: { leads: 'todos', funilIds: null },
    });
    const cadastro = await amb.api(admin).post('/api/contas').send({ nomeConta: 'Outra', nome: 'X' });
    expect(cadastro.status).toBe(404);
  });

  it('sem token ou token inválido → 401', async () => {
    const r = await amb.api({ id: '', email: '', jwt: 'invalido' }).get('/api/eu');
    expect(r.status).toBe(401);
    expect(r.body.erro.codigo).toBe('nao_autenticado');
  });

  it('chave anon ou service_role no lugar do token de usuário → 401', async () => {
    for (const chave of [inject('supabaseAnonKey'), inject('supabaseServiceKey')]) {
      const r = await amb.api({ id: '', email: '', jwt: chave }).get('/api/eu');
      expect(r.status).toBe(401);
      expect(r.body.erro.codigo).toBe('nao_autenticado');
    }
  });

  it('atendente não cria conexão (403)', async () => {
    const { contaId, funil } = await amb.criarConta();
    const atendente = await amb.criarMembro(contaId, 'Atendente');
    const r = await amb.api(atendente).post('/api/conexoes').send({
      nome: 'X',
      evolutionUrl: 'https://evolution.example.test',
      instancia: 'x',
      token: 'token-de-teste',
      funilEntradaId: funil.id,
    });
    expect(r.status).toBe(403);
    expect(amb.fake.dados).toHaveLength(0);
  });

  it('Evolution inacessível → 422 e nada gravado', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    amb.fake.falharEstado = true;
    const r = await amb.api(admin).post('/api/conexoes').send({
      nome: 'X',
      evolutionUrl: 'https://evolution.example.test',
      instancia: 'x',
      token: 'token-de-teste',
      funilEntradaId: funil.id,
    });
    expect(r.status).toBe(422);
    const { count } = await amb.admin.from('conexoes').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(count).toBe(0);
  });

  it('atendente sem acesso não envia em conversa invisível (404); com acesso, envia', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook, mensagemTexto('5511987654321', 'oi'));
    const { data: conversa } = await amb.admin.from('conversas').select('id, lead_id').eq('conta_id', contaId).single();

    const semAcesso = await amb.criarMembro(contaId, 'Atendente');
    const comAcesso = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);

    const r = await amb.api(semAcesso).post(`/api/conversas/${conversa!.id}/mensagens`).send({ texto: 'oi' });
    expect(r.status).toBe(404);
    expect(amb.fake.enviosTexto).toHaveLength(0);
    expect((await amb.api(semAcesso).patch(`/api/leads/${conversa!.lead_id}`).send({ nome: 'X' })).status).toBe(404);

    const ok = await amb.api(comAcesso).post(`/api/conversas/${conversa!.id}/mensagens`).send({ texto: 'oi' });
    expect(ok.status).toBe(201);
    // Agora a conversa é do comAcesso: outro atendente com acesso à conexão não a vê mais.
    const outro = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    expect((await amb.api(outro).post(`/api/conversas/${conversa!.id}/assumir`)).status).toBe(404);

    // Transferir: só responsável ou admin; destino precisa de acesso.
    expect((await amb.api(comAcesso).post(`/api/conversas/${conversa!.id}/transferir`).send({ usuarioId: semAcesso.id })).status).toBe(422);
    const t = await amb.api(comAcesso).post(`/api/conversas/${conversa!.id}/transferir`).send({ usuarioId: outro.id });
    expect(t.status).toBe(200);
    expect(t.body.responsavel_id).toBe(outro.id);
  });

  it('conta alheia não é visível nem para admin', async () => {
    const a = await amb.criarConta();
    const b = await amb.criarConta();
    const { webhook } = await amb.criarConexao(a.admin, a.funil.id);
    await amb.webhook(webhook, mensagemTexto('5511987654321', 'oi'));
    const { data: conversa } = await amb.admin.from('conversas').select('id').eq('conta_id', a.contaId).single();
    const r = await amb.api(b.admin).post(`/api/conversas/${conversa!.id}/mensagens`).send({ texto: 'x' });
    expect(r.status).toBe(404);
    expect((await amb.api(b.admin).patch(`/api/etapas/${a.funil.etapas[0]!.id}`).send({ nome: 'X' })).status).toBe(404);
  });

  it('convite cria membro com o cargo e acesso às conexões; cargo de outra conta → 422; e-mail já membro → 409', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { conexao } = await amb.criarConexao(admin, funil.id);
    const email = `convidado-${Date.now()}@example.test`;
    const supervisor = await amb.cargoId(contaId, 'Supervisor');
    const r = await amb.api(admin).post('/api/convites').send({ email, nome: 'Convidado', cargoId: supervisor });
    expect(r.status).toBe(201);
    expect(r.body).toEqual({
      usuarioId: expect.any(String),
      email,
      nome: 'Convidado',
      cargo: { id: supervisor, nome: 'Supervisor', acessoTotal: false },
    });
    amb.registrarUsuario(r.body.usuarioId);
    const { data: m } = await amb.admin.from('membros').select('cargo_id').eq('usuario_id', r.body.usuarioId).single();
    expect(m!.cargo_id).toBe(supervisor);
    const { data: uc } = await amb.admin.from('usuario_conexoes').select('conexao_id').eq('usuario_id', r.body.usuarioId);
    expect(uc).toEqual([{ conexao_id: conexao.id }]);

    const de2 = await amb.api(admin).post('/api/convites').send({ email, nome: 'Convidado', cargoId: supervisor });
    expect(de2.status).toBe(409);

    // Já é de outra conta, ou já tem cadastro sem conta: a mesma mensagem genérica.
    const outra = await amb.criarConta();
    const sozinho = await amb.criarUsuario('sem-conta');
    for (const e of [outra.admin.email, sozinho.email]) {
      const r2 = await amb.api(admin).post('/api/convites').send({ email: e, nome: 'X', cargoId: supervisor });
      expect(r2.status).toBe(409);
      expect(r2.body.erro).toEqual({ codigo: 'convite_recusado', mensagem: 'Não foi possível convidar este e-mail.' });
    }
    // Cargo de outra conta (ou inexistente) → 422, sem convidar.
    const deFora = await amb.cargoId(outra.contaId, 'Atendente');
    for (const cargoId of [deFora, randomUUID()]) {
      const r3 = await amb.api(admin).post('/api/convites').send({ email: `fora-${randomUUID()}@example.test`, nome: 'X', cargoId });
      expect(r3.status).toBe(422);
      expect(r3.body.erro.codigo).toBe('cargo_invalido');
    }
    const atendente = await amb.criarMembro(contaId, 'Atendente');
    const semPermissao = await amb
      .api(atendente)
      .post('/api/convites')
      .send({ email: 'x@example.test', nome: 'X', cargoId: supervisor });
    expect(semPermissao.status).toBe(403);
  });
  it('GET /api/membros: atendente → 403; admin vê a lista com status pendente/ativo', async () => {
    const { admin, contaId } = await amb.criarConta();
    const atendente = await amb.criarMembro(contaId, 'Atendente');
    expect((await amb.api(atendente).get('/api/membros')).status).toBe(403);

    const email = `pendente-${Date.now()}@example.test`;
    const atendenteId = await amb.cargoId(contaId, 'Atendente');
    const c = await amb.api(admin).post('/api/convites').send({ email, nome: 'Pendente', cargoId: atendenteId });
    expect(c.status).toBe(201);
    amb.registrarUsuario(c.body.usuarioId);

    // Membro de outra conta não aparece.
    await amb.criarConta();

    const r = await amb.api(admin).get('/api/membros');
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(3);
    const porId = Object.fromEntries((r.body as { usuarioId: string }[]).map((m) => [m.usuarioId, m]));
    const cargoAtendente = { id: atendenteId, nome: 'Atendente', acessoTotal: false };
    expect(porId[admin.id]).toMatchObject({
      nome: 'Admin Teste',
      email: admin.email,
      cargo: { id: await amb.cargoId(contaId, 'Administrador'), nome: 'Administrador', acessoTotal: true },
      status: 'ativo',
    });
    expect(porId[atendente.id]).toMatchObject({ cargo: cargoAtendente, status: 'ativo' });
    expect(porId[c.body.usuarioId]).toMatchObject({ nome: 'Pendente', email, cargo: cargoAtendente, status: 'pendente' });
    for (const m of r.body) expect(m.papel).toBeUndefined();
    for (const m of r.body) expect(typeof m.criadoEm).toBe('string');
  });

  it('reenviar convite: só admin, só da própria conta, só pendente', async () => {
    const { admin, contaId } = await amb.criarConta();
    const email = `reenvio-${Date.now()}@example.test`;
    const c = await amb
      .api(admin)
      .post('/api/convites')
      .send({ email, nome: 'Convidado', cargoId: await amb.cargoId(contaId, 'Atendente') });
    expect(c.status).toBe(201);
    amb.registrarUsuario(c.body.usuarioId);
    const pendenteId: string = c.body.usuarioId;

    const r = await amb.api(admin).post(`/api/convites/${pendenteId}/reenviar`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ usuarioId: pendenteId, email, status: 'pendente' });

    const atendente = await amb.criarMembro(contaId, 'Atendente');
    expect((await amb.api(atendente).post(`/api/convites/${pendenteId}/reenviar`).send()).status).toBe(403);
    // Já entrou no sistema → 409.
    const ativo = await amb.api(admin).post(`/api/convites/${atendente.id}/reenviar`);
    expect(ativo.status).toBe(409);
    expect(ativo.body.erro.codigo).toBe('convite_ja_aceito');
    // De outra conta, inexistente ou id inválido → 404.
    const outra = await amb.criarConta();
    expect((await amb.api(outra.admin).post(`/api/convites/${pendenteId}/reenviar`)).status).toBe(404);
    expect((await amb.api(admin).post(`/api/convites/${outra.admin.id}/reenviar`)).status).toBe(404);
    expect((await amb.api(admin).post('/api/convites/nao-e-uuid/reenviar')).status).toBe(404);
  });

  it('reenviar convite: falha do Auth vira erro genérico', async () => {
    const { admin, contaId } = await amb.criarConta();
    // Criado já confirmado e sem login: pendente, mas o Auth recusa convidar e-mail confirmado.
    const u = await amb.admin.auth.admin.createUser({ email: `confirmado-${Date.now()}@example.test`, email_confirm: true });
    amb.registrarUsuario(u.data.user!.id);
    await amb.admin
      .from('membros')
      .insert({
        conta_id: contaId,
        usuario_id: u.data.user!.id,
        cargo_id: await amb.cargoId(contaId, 'Atendente'),
        nome: 'X',
        email: u.data.user!.email!,
      });
    const r = await amb.api(admin).post(`/api/convites/${u.data.user!.id}/reenviar`);
    expect(r.status).toBe(502);
    expect(r.body.erro).toEqual({ codigo: 'convite_falhou', mensagem: 'Não foi possível reenviar o convite.' });
  });

  it('URL da Evolution interna (metadata, localhost, DNS privado) → 422 sem chamar o provedor; vale no PATCH', async () => {
    const { admin, funil } = await amb.criarConta();
    for (const evolutionUrl of [
      'http://169.254.169.254',
      'http://localhost:8080',
      'http://127.0.0.1:8080',
      'https://interna.example.test',
      'https://evolution.example.test/?x=1',
      'https://usuario:senha@evolution.example.test',
    ]) {
      const r = await amb.api(admin).post('/api/conexoes').send({
        nome: 'X',
        evolutionUrl,
        instancia: 'x',
        token: 'token-de-teste',
        funilEntradaId: funil.id,
      });
      expect(r.status, evolutionUrl).toBe(422);
    }
    expect(amb.fake.dados).toHaveLength(0);

    const { conexao } = await amb.criarConexao(admin, funil.id);
    const chamadas = amb.fake.dados.length;
    const p = await amb.api(admin).patch(`/api/conexoes/${conexao.id}`).send({ evolutionUrl: 'http://169.254.169.254', token: 'token-de-teste' });
    expect(p.status).toBe(422);
    expect(p.body.erro.codigo).toBe('url_nao_permitida');
    expect(amb.fake.dados).toHaveLength(chamadas);
  });

  it('mesma URL (sem diferenciar maiúsculas) e instância de outra conexão → 409 antes de configurar o webhook', async () => {
    const a = await amb.criarConta();
    await amb.criarConexao(a.admin, a.funil.id, 'instancia-compartilhada');
    const b = await amb.criarConta();
    const webhookAntes = amb.fake.webhookUrl;
    const r = await amb.api(b.admin).post('/api/conexoes').send({
      nome: 'Y',
      evolutionUrl: 'https://EVOLUTION.example.test/',
      instancia: 'instancia-compartilhada',
      token: 'token-de-teste',
      funilEntradaId: b.funil.id,
    });
    expect(r.status).toBe(409);
    expect(r.body.erro).toEqual({ codigo: 'instancia_em_uso', mensagem: 'Esta instância já está ligada a outra conexão.' });
    expect(amb.fake.webhookUrl).toBe(webhookAntes);

    // PATCH de outra conexão para a mesma instância também é 409.
    const { conexao } = await amb.criarConexao(b.admin, b.funil.id);
    const p = await amb.api(b.admin).patch(`/api/conexoes/${conexao.id}`).send({ instancia: 'instancia-compartilhada', token: 'token-de-teste' });
    expect(p.status).toBe(409);
  });

  it('rate limits: /api por usuário, convites e conexões por conta', async () => {
    const outro = new Ambiente({ limites: { apiPorMinuto: 5, convitesPorHora: 1, conexoesPorHora: 1 } });
    try {
      const { admin, funil } = await outro.criarConta(); // pelo RPC, sem requisição
      await outro.criarConexao(admin, funil.id); // 1
      const conexao2 = await outro.api(admin).post('/api/conexoes').send({}); // 2: limite de conexões por hora
      expect(conexao2.status).toBe(429);
      const c1 = await outro.api(admin).post('/api/convites').send({ email: 'nao-valido', nome: 'X', cargoId: randomUUID() }); // 3
      expect(c1.status).toBe(422);
      const c2 = await outro.api(admin).post('/api/convites').send({ email: 'nao-valido', nome: 'X', cargoId: randomUUID() }); // 4
      expect(c2.status).toBe(429);
      // O reenvio divide o limite com os convites.
      const reenvio = await outro.api(admin).post(`/api/convites/${admin.id}/reenviar`); // 5
      expect(reenvio.status).toBe(429);
      const eu = await outro.api(admin).get('/api/eu'); // 6: passa do limite geral
      expect(eu.status).toBe(429);
      expect(eu.body.erro.codigo).toBe('muitas_requisicoes');
      // Outro usuário não é afetado pelo limite do primeiro.
      const segundo = await outro.criarUsuario('outro');
      expect((await outro.api(segundo).get('/api/eu')).status).toBe(403);
    } finally {
      await outro.limpar();
    }
  });
});
