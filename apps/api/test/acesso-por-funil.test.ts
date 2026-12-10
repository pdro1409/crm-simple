import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const CHAVES_ATENDENTE = [
  'mensagens.ver',
  'mensagens.enviar',
  'funil.ver',
  'funil.mover',
  'negocios.editar',
  'leads.ver',
  'leads.editar',
  'dashboard.ver',
];

describe('acesso por funil: alcance do cargo, pessoas do funil, negócios e dashboard', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  /**
   * Conta com conexão, dois funis (F1 = entrada, F2) e um lead com negócio em cada (lead2 tem o negócio movido para
   * o F2); `restrito` (só os funis em que está, ainda em nenhum) atende o número.
   */
  async function cenario() {
    const base = await amb.criarConta();
    const { admin, contaId, funil: f1 } = base;
    const { conexao, webhook } = await amb.criarConexao(admin, f1.id);
    const f2 = (await amb.api(admin).post('/api/funis').send({ nome: 'Pós-venda' })).body as {
      id: string;
      etapas: { id: string }[];
    };
    await amb.webhook(webhook, mensagemTexto('5511987650011', 'oi'));
    await amb.webhook(webhook, mensagemTexto('5511987650012', 'oi'));
    const { data: leads } = await amb.admin.from('leads').select('id, telefone').eq('conta_id', contaId).order('telefone');
    const [lead1, lead2] = leads as unknown as [{ id: string }, { id: string }];
    expect((await amb.moverNegocioDoLead(admin, lead2.id, f2.etapas[0]!.id)).status).toBe(200);
    const negocio1 = await amb.negocioDoLead(lead1.id);
    const negocio2 = await amb.negocioDoLead(lead2.id);

    const cargo = await amb.api(admin).post('/api/cargos').send({
      nome: 'Restrito',
      chaves: CHAVES_ATENDENTE,
      alcanceFunis: 'proprios',
      alcanceLeads: 'todos',
    });
    expect(cargo.status).toBe(201);
    const restrito = await amb.criarMembro(contaId, cargo.body.id as string, [conexao.id]);
    return { ...base, f1, f2, lead1, lead2, negocio1, negocio2, cargoId: cargo.body.id as string, restrito, conexao };
  }

  async function eu(u: Usuario) {
    const r = await amb.api(u).get('/api/eu');
    expect(r.status).toBe(200);
    return r.body as { alcance: { leads: string; funilIds: string[] | null } };
  }

  it('cargo guarda o alcance: cria, edita, duplica; o padrão é todos/todos; valor inválido → 422', async () => {
    const { admin } = await amb.criarConta();
    const padrao = await amb.api(admin).post('/api/cargos').send({ nome: 'Padrão', chaves: ['funil.ver'] });
    expect(padrao.body).toMatchObject({ alcanceFunis: 'todos', alcanceLeads: 'todos' });

    const criado = await amb
      .api(admin)
      .post('/api/cargos')
      .send({ nome: 'Vendas', chaves: ['funil.ver'], alcanceFunis: 'proprios', alcanceLeads: 'funis' });
    expect(criado.status).toBe(201);
    expect(criado.body).toMatchObject({ alcanceFunis: 'proprios', alcanceLeads: 'funis' });

    const soLeads = await amb.api(admin).patch(`/api/cargos/${criado.body.id}`).send({ alcanceLeads: 'meus' });
    expect(soLeads.body).toMatchObject({ alcanceFunis: 'proprios', alcanceLeads: 'meus', chaves: ['funil.ver'] });
    const soNome = await amb.api(admin).patch(`/api/cargos/${criado.body.id}`).send({ nome: 'Vendas 2' });
    expect(soNome.body).toMatchObject({ nome: 'Vendas 2', alcanceFunis: 'proprios', alcanceLeads: 'meus' });

    const copia = await amb.api(admin).post(`/api/cargos/${criado.body.id}/duplicar`);
    expect(copia.body).toMatchObject({ alcanceFunis: 'proprios', alcanceLeads: 'meus' });

    const invalido = await amb.api(admin).patch(`/api/cargos/${criado.body.id}`).send({ alcanceFunis: 'alguns' });
    expect(invalido.status).toBe(422);

    const lista = await amb.api(admin).get('/api/cargos');
    const administrador = (lista.body as { sistema: boolean; alcanceFunis: string; alcanceLeads: string }[]).find(
      (c) => c.sistema,
    );
    expect(administrador).toMatchObject({ alcanceFunis: 'todos', alcanceLeads: 'todos' });
  });

  it('pessoas do funil: adicionar e remover mudam o alcance em /api/eu; admin sempre vê todos', async () => {
    const { admin, f1, f2, restrito } = await cenario();
    expect((await eu(admin)).alcance).toEqual({ leads: 'todos', funilIds: null });
    expect((await eu(restrito)).alcance).toEqual({ leads: 'todos', funilIds: [] });

    const add = await amb.api(admin).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: restrito.id });
    expect(add.status).toBe(201);
    // Repetir não duplica.
    expect((await amb.api(admin).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: restrito.id })).status).toBe(201);
    expect((await eu(restrito)).alcance.funilIds).toEqual([f1.id]);
    await amb.api(admin).post(`/api/funis/${f2.id}/membros`).send({ usuarioId: restrito.id });
    expect((await eu(restrito)).alcance.funilIds).toEqual([f1.id, f2.id]);

    const rem = await amb.api(admin).delete(`/api/funis/${f1.id}/membros/${restrito.id}`);
    expect(rem.status).toBe(204);
    expect((await eu(restrito)).alcance.funilIds).toEqual([f2.id]);

    // Pela RLS a lista é da conta.
    const { data } = await amb.clienteDe(admin).from('funil_membros').select('funil_id, usuario_id');
    expect(data).toEqual([{ funil_id: f2.id, usuario_id: restrito.id }]);

    // Aviso de Realtime: a linha da própria pessoa em alcance_sinais, legível só por ela.
    const { data: meuSinal } = await amb.clienteDe(restrito).from('alcance_sinais').select('usuario_id');
    expect(meuSinal).toEqual([{ usuario_id: restrito.id }]);
    const { data: sinalAlheio } = await amb.clienteDe(admin).from('alcance_sinais').select('usuario_id');
    expect(sinalAlheio).toEqual([]);
  });

  it('pessoas do funil: só o Administrador inclui ou tira a si mesmo', async () => {
    const { admin, contaId, conexao, f1, restrito } = await cenario();
    const gestaoId = await amb.criarCargo(contaId, 'Gestão', ['funil.ver', 'funis.gerenciar']);
    const gestor = await amb.criarMembro(contaId, gestaoId, [conexao.id]);

    // Outras pessoas: pode.
    expect((await amb.api(gestor).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: restrito.id })).status).toBe(201);
    // A si mesmo: não (nem incluir, nem tirar).
    const incluir = await amb.api(gestor).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: gestor.id });
    expect(incluir.status).toBe(403);
    await amb.api(admin).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: gestor.id });
    expect((await amb.api(gestor).delete(`/api/funis/${f1.id}/membros/${gestor.id}`)).status).toBe(403);

    // Administrador: a si mesmo, sim.
    expect((await amb.api(admin).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: admin.id })).status).toBe(201);
    expect((await amb.api(admin).delete(`/api/funis/${f1.id}/membros/${admin.id}`)).status).toBe(204);
  });

  it('pessoas do funil: pessoa ou funil de outra conta → 422/404; sem funis.gerenciar → 403', async () => {
    const { admin, f1, restrito } = await cenario();
    const outra = await amb.criarConta();
    const alheia = await amb.api(admin).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: outra.admin.id });
    expect(alheia.status).toBe(422);
    expect(alheia.body.erro.codigo).toBe('membro_invalido');
    const funilAlheio = await amb.api(outra.admin).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: outra.admin.id });
    expect(funilAlheio.status).toBe(404);
    expect((await amb.api(restrito).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: restrito.id })).status).toBe(403);
  });

  it('mover negócio: destino fora do alcance → 403; dentro do alcance ou no funil atual do negócio → 200', async () => {
    const { admin, f1, f2, negocio1, negocio2, restrito } = await cenario();
    await amb.api(admin).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: restrito.id });
    const mover = (u: typeof admin, id: string, etapaId: string) =>
      amb.api(u).post(`/api/negocios/${id}/mover`).send({ etapaId });

    // negocio1 está no F1 (alcance): mover para o F2 (fora) é recusado e nada muda.
    const fora = await mover(restrito, negocio1.id, f2.etapas[1]!.id);
    expect(fora.status).toBe(403);
    const { data: semMudar } = await amb.admin.from('negocios').select('funil_id').eq('id', negocio1.id).single();
    expect(semMudar!.funil_id).toBe(f1.id);
    const dentro = await mover(restrito, negocio1.id, f1.etapas[1]!.id);
    expect(dentro.status).toBe(200);
    expect(dentro.body.etapa_id).toBe(f1.etapas[1]!.id);

    // negocio2 está no F2 (fora do alcance), mas a conversa é visível: anda dentro do próprio funil e pode vir para o F1.
    expect((await mover(restrito, negocio2.id, f2.etapas[1]!.id)).status).toBe(200);
    expect((await mover(restrito, negocio2.id, f1.etapas[0]!.id)).status).toBe(200);
    // Já no F1, voltar para o F2 é sair do alcance.
    expect((await mover(restrito, negocio2.id, f2.etapas[0]!.id)).status).toBe(403);

    // Administrador: qualquer funil.
    expect((await mover(admin, negocio1.id, f2.etapas[0]!.id)).status).toBe(200);
  });

  it('criar negócio: etapa de funil fora do alcance → 403; no alcance → 201', async () => {
    const { admin, f1, f2, lead1, restrito } = await cenario();
    await amb.api(admin).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: restrito.id });

    const fora = await amb.api(restrito).post('/api/negocios').send({ leadId: lead1.id, etapaId: f2.etapas[0]!.id });
    expect(fora.status).toBe(403);
    const { count } = await amb.admin
      .from('negocios')
      .select('id', { count: 'exact', head: true })
      .eq('lead_id', lead1.id)
      .eq('funil_id', f2.id);
    expect(count).toBe(0);

    const dentro = await amb
      .api(restrito)
      .post('/api/negocios')
      .send({ leadId: lead1.id, etapaId: f1.etapas[1]!.id, titulo: 'Segundo', valor: 10 });
    expect(dentro.status).toBe(201);
    expect(dentro.body).toMatchObject({ funil_id: f1.id, etapa_id: f1.etapas[1]!.id });

    expect((await amb.api(admin).post('/api/negocios').send({ leadId: lead1.id, etapaId: f2.etapas[0]!.id })).status).toBe(
      201,
    );
  });

  it('dashboard: cargo restrito vê os números de negócio só dos funis do alcance; funil fora → 422', async () => {
    const { admin, f1, f2, restrito } = await cenario();
    await amb.api(admin).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: restrito.id });
    const agora = Date.now();
    const periodo = {
      inicio: new Date(agora - 24 * 3600_000).toISOString(),
      fim: new Date(agora + 24 * 3600_000).toISOString(),
    };
    type Dash = { numeros: { em_aberto: { quantidade: number } }; funil_agora: { funil_id: string } | null };

    const todos = await amb.api(admin).get('/api/dashboard').query(periodo);
    expect(todos.status).toBe(200);
    expect((todos.body as Dash).numeros.em_aberto.quantidade).toBe(2);

    const meu = await amb.api(restrito).get('/api/dashboard').query(periodo);
    expect(meu.status).toBe(200);
    expect((meu.body as Dash).numeros.em_aberto.quantidade).toBe(1);
    expect((meu.body as Dash).funil_agora?.funil_id).toBe(f1.id);

    const doF1 = await amb.api(restrito).get('/api/dashboard').query({ ...periodo, funilId: f1.id });
    expect((doF1.body as Dash).numeros.em_aberto.quantidade).toBe(1);
    const fora = await amb.api(restrito).get('/api/dashboard').query({ ...periodo, funilId: f2.id });
    expect(fora.status).toBe(422);
    expect(fora.body.erro.codigo).toBe('funil_invalido');

    // Em nenhum funil: nenhum número de negócio.
    await amb.api(admin).delete(`/api/funis/${f1.id}/membros/${restrito.id}`);
    const nenhum = await amb.api(restrito).get('/api/dashboard').query(periodo);
    expect((nenhum.body as Dash).numeros.em_aberto.quantidade).toBe(0);
    expect((nenhum.body as Dash).funil_agora).toBeNull();
  });

  it('RLS: restrito lê os funis em que está e os dos negócios das suas conversas; ficha via conversa continua', async () => {
    const { admin, f1, f2, lead2, restrito } = await cenario();
    const f3 = (await amb.api(admin).post('/api/funis').send({ nome: 'Vazio' })).body as { id: string };
    await amb.api(admin).post(`/api/funis/${f1.id}/membros`).send({ usuarioId: restrito.id });
    const cliente = amb.clienteDe(restrito);

    const { data: funis } = await cliente.from('funis').select('id').order('posicao');
    expect(funis!.map((f) => f.id)).toEqual([f1.id, f2.id]);
    expect(funis!.map((f) => f.id)).not.toContain(f3.id);

    const { data: alcance } = await cliente.rpc('meu_alcance');
    expect(alcance).toEqual([{ leads: 'todos', todos_funis: false, funil_ids: [f1.id] }]);

    // Ficha do lead 2 (negócio no F2, fora do alcance) pela conversa: lead, negócio e etapa legíveis.
    const { data: ficha } = await cliente
      .from('leads')
      .select('id, negocios(funil_id, etapa:etapas(nome))')
      .eq('id', lead2.id)
      .single();
    expect(ficha).toEqual({ id: lead2.id, negocios: [{ funil_id: f2.id, etapa: { nome: 'Novo' } }] });
  });

  it('alcance de leads em /api/eu: dos funis e só meus', async () => {
    const { admin, contaId, conexao } = await cenario();
    const dosFunis = await amb
      .api(admin)
      .post('/api/cargos')
      .send({ nome: 'Dos funis', chaves: CHAVES_ATENDENTE, alcanceFunis: 'todos', alcanceLeads: 'funis' });
    const meus = await amb
      .api(admin)
      .post('/api/cargos')
      .send({ nome: 'Meus', chaves: CHAVES_ATENDENTE, alcanceLeads: 'meus' });
    const a = await amb.criarMembro(contaId, dosFunis.body.id as string, [conexao.id]);
    const b = await amb.criarMembro(contaId, meus.body.id as string, [conexao.id]);
    expect((await eu(a)).alcance).toEqual({ leads: 'funis', funilIds: null });
    expect((await eu(b)).alcance).toEqual({ leads: 'meus', funilIds: null });
  });
});
