import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const CPF = '38471926555';
const CPF_FORMATADO = '384.719.265-55';
const CNPJ = '11222333000181';

describe('dados do lead (ficha)', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  /** Conta com conexão e dois leads; atendente com acesso à conexão e outro sem. */
  async function cenario() {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook, mensagemTexto('5511987650001', 'oi'));
    await amb.webhook(webhook, mensagemTexto('5511987650002', 'oi'));
    const { data: leads } = await amb.admin.from('leads').select('id, telefone').eq('conta_id', contaId).order('telefone');
    const comAcesso = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const semAcesso = await amb.criarMembro(contaId, 'Atendente');
    return { admin, contaId, funil, conexao, lead1: leads![0]!.id, lead2: leads![1]!.id, comAcesso, semAcesso };
  }

  async function eventos(leadId: string) {
    const { data } = await amb.admin
      .from('lead_movimentos')
      .select('*')
      .eq('lead_id', leadId)
      .neq('tipo', 'movimento')
      .order('criado_em');
    return data ?? [];
  }

  it('PATCH grava os campos, devolve o lead sem o documento e registra um evento por campo', async () => {
    const { lead1, comAcesso } = await cenario();
    const r = await amb.api(comAcesso).patch(`/api/leads/${lead1}`).send({
      email: 'Maria@Example.test',
      aniversario: { dia: 12, mes: 3, ano: 1990 },
      documento: CPF_FORMATADO,
      empresa: 'Loja da Maria',
      cep: '01310-100',
      logradouro: 'Avenida Paulista',
      numero: '1000',
      bairro: 'Bela Vista',
      cidade: 'São Paulo',
      uf: 'sp',
    });
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty('documento');
    expect(r.body).toMatchObject({
      email: 'maria@example.test',
      aniversario_dia: 12,
      aniversario_mes: 3,
      aniversario_ano: 1990,
      documento_mascarado: '***.***.***-55',
      cep: '01310100',
      uf: 'SP',
    });
    expect(JSON.stringify(r.body)).not.toContain(CPF);

    const evs = await eventos(lead1);
    expect(evs.map((e) => [e.tipo, e.campo, e.usuario_id])).toEqual(
      ['email', 'aniversario', 'cpf', 'empresa', 'endereco'].map((c) => ['dado_alterado', c, comAcesso.id]),
    );
    expect(JSON.stringify(evs)).not.toContain(CPF);

    // Apagar com "" ou null.
    const apaga = await amb.api(comAcesso).patch(`/api/leads/${lead1}`).send({ email: '', aniversario: null });
    expect(apaga.status).toBe(200);
    expect(apaga.body).toMatchObject({ email: null, aniversario_dia: null, aniversario_mes: null, aniversario_ano: null });
  });

  it('valida os campos (422) e não grava nada', async () => {
    const { lead1, admin } = await cenario();
    const casos = [
      { documento: '384.719.265-54' },
      { documento: '123' },
      { email: 'sem-arroba' },
      { aniversario: { dia: 29, mes: 2, ano: 2023 } },
      { aniversario: { dia: 31, mes: 4 } },
      { aniversario: { dia: 1, mes: 1, ano: new Date().getFullYear() + 1 } },
      { cep: '123' },
      { uf: 'XX' },
      { campoQueNaoExiste: 'x' },
      {},
    ];
    for (const corpo of casos) {
      const r = await amb.api(admin).patch(`/api/leads/${lead1}`).send(corpo);
      expect(r.status, JSON.stringify(corpo)).toBe(422);
    }
    expect(await eventos(lead1)).toHaveLength(0);
    const ok = await amb.api(admin).patch(`/api/leads/${lead1}`).send({ aniversario: { dia: 29, mes: 2 } });
    expect(ok.status).toBe(200);
  });

  it('documento repetido na conta: 409 documento_duplicado com o leadId do existente', async () => {
    const { lead1, lead2, admin } = await cenario();
    expect((await amb.api(admin).patch(`/api/leads/${lead1}`).send({ documento: CPF })).status).toBe(200);
    const r = await amb.api(admin).patch(`/api/leads/${lead2}`).send({ documento: CPF_FORMATADO });
    expect(r.status).toBe(409);
    expect(r.body.erro.codigo).toBe('documento_duplicado');
    expect(r.body.erro.mensagem).toBe('Já existe um lead com este CPF.');
    expect(r.body.leadId).toBe(lead1);
    // O mesmo lead pode regravar o próprio documento.
    expect((await amb.api(admin).patch(`/api/leads/${lead1}`).send({ documento: CPF })).status).toBe(200);

    const cnpj = await amb.api(admin).patch(`/api/leads/${lead2}`).send({ documento: CNPJ });
    expect(cnpj.body.documento_mascarado).toBe('**.***.***/****-81');
  });

  it('409 documento_duplicado não revela o leadId de lead que o membro não vê', async () => {
    const { lead1, lead2, admin, comAcesso } = await cenario();
    expect((await amb.api(admin).patch(`/api/leads/${lead1}`).send({ documento: CPF })).status).toBe(200);
    // A conversa do lead1 passa a ser do admin: o atendente deixa de vê-la.
    await amb.admin.from('conversas').update({ responsavel_id: admin.id }).eq('lead_id', lead1);

    const r = await amb.api(comAcesso).patch(`/api/leads/${lead2}`).send({ documento: CPF });
    expect(r.status).toBe(409);
    expect(r.body.erro.codigo).toBe('documento_duplicado');
    expect(r.body).not.toHaveProperty('leadId');
  });

  it('revelar devolve o número inteiro e registra o evento sem o número', async () => {
    const { lead1, lead2, comAcesso, semAcesso } = await cenario();
    await amb.api(comAcesso).patch(`/api/leads/${lead1}`).send({ documento: CPF });

    const r = await amb.api(comAcesso).post(`/api/leads/${lead1}/documento/revelar`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ documento: CPF });
    expect(r.headers['cache-control']).toBe('no-store');
    const evs = await eventos(lead1);
    expect(evs.at(-1)).toMatchObject({ tipo: 'documento_revelado', campo: 'cpf', usuario_id: comAcesso.id });
    expect(JSON.stringify(evs)).not.toContain(CPF);

    expect((await amb.api(semAcesso).post(`/api/leads/${lead1}/documento/revelar`)).status).toBe(404);
    expect((await amb.api(comAcesso).post(`/api/leads/${lead2}/documento/revelar`)).status).toBe(404);
  });

  it('busca por documento devolve só o id, e só de lead visível; registra quem buscou sem o número', async () => {
    const { lead1, admin, comAcesso, semAcesso } = await cenario();
    await amb.api(admin).patch(`/api/leads/${lead1}`).send({ documento: CPF });
    const antes = (await eventos(lead1)).length;

    const r = await amb.api(comAcesso).post('/api/leads/busca-documento').send({ documento: CPF_FORMATADO });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ leadId: lead1 });
    const evs = await eventos(lead1);
    expect(evs).toHaveLength(antes + 1);
    expect(evs.at(-1)).toMatchObject({ tipo: 'documento_buscado', campo: 'cpf', usuario_id: comAcesso.id });
    expect(JSON.stringify(evs)).not.toContain(CPF);

    // Quem não vê o lead não acha nada e não deixa evento.
    expect((await amb.api(semAcesso).post('/api/leads/busca-documento').send({ documento: CPF })).body).toEqual({ leadId: null });
    expect(await eventos(lead1)).toHaveLength(antes + 1);
    expect((await amb.api(admin).post('/api/leads/busca-documento').send({ documento: '11144477735' })).body).toEqual({ leadId: null });
    expect((await amb.api(admin).post('/api/leads/busca-documento').send({ documento: '123' })).status).toBe(422);
  });

  it('pela RLS, o front não lê nem filtra pelo documento, só vê a máscara', async () => {
    const { lead1, admin } = await cenario();
    await amb.api(admin).patch(`/api/leads/${lead1}`).send({ documento: CPF });
    const cliente = amb.clienteDe(admin);
    // A coluna não existe mais em leads: nem select nem filtro por ela.
    const coluna = await cliente.from('leads').select('id, documento').eq('id', lead1);
    expect(coluna.error?.code).toBe('42703');
    const filtro = await cliente.from('leads').select('id').eq('documento', CPF);
    expect(filtro.error?.code).toBe('42703');
    // select * funciona e só traz a máscara.
    const tudo = await cliente.from('leads').select('*').eq('id', lead1).single();
    expect(tudo.error).toBeNull();
    expect(tudo.data).not.toHaveProperty('documento');
    expect(tudo.data?.documento_mascarado).toBe('***.***.***-55');
    expect(JSON.stringify(tudo.data)).not.toContain(CPF);
    // A tabela do número não tem grant para o front.
    const tabela = await cliente.from('lead_documentos').select('*');
    expect(tabela.error?.code).toBe('42501');

    const mover = await amb.api(admin).post(`/api/leads/${lead1}/mover`).send({
      etapaId: (await amb.admin.from('leads').select('etapa_id').eq('id', lead1).single()).data!.etapa_id,
    });
    expect(JSON.stringify(mover.body)).not.toContain(CPF);
  });

  it('cargo sem leads.editar não edita a ficha, não revela o documento nem escreve anotação (403)', async () => {
    const { contaId, conexao, lead1, admin } = await cenario();
    await amb.api(admin).patch(`/api/leads/${lead1}`).send({ documento: CPF });
    const cargo = await amb.criarCargo(contaId, 'Só leitura', ['mensagens.ver', 'leads.ver']);
    const leitor = await amb.criarMembro(contaId, cargo, [conexao.id]);
    const api = amb.api(leitor);
    expect((await api.patch(`/api/leads/${lead1}`).send({ email: 'x@example.test' })).status).toBe(403);
    expect((await api.post(`/api/leads/${lead1}/documento/revelar`)).status).toBe(403);
    expect((await api.post(`/api/leads/${lead1}/telefones`).send({ numero: '11 3333-4444' })).status).toBe(403);
    expect((await api.post(`/api/leads/${lead1}/anotacoes`).send({ texto: 'x' })).status).toBe(403);
    // Buscar pelo documento continua liberado para quem vê leads.
    expect((await api.post('/api/leads/busca-documento').send({ documento: CPF })).body).toEqual({ leadId: lead1 });
  });

  it('PATCH com documento entra no limite de documento; sem documento não conta', async () => {
    const outro = new Ambiente({ limites: { documentoPorMinuto: 1 } });
    try {
      const { admin, contaId, funil } = await outro.criarConta();
      const { webhook } = await outro.criarConexao(admin, funil.id);
      await outro.webhook(webhook, mensagemTexto('5511987650001', 'oi'));
      const { data: lead } = await outro.admin.from('leads').select('id').eq('conta_id', contaId).single();
      const api = outro.api(admin);
      expect((await api.patch(`/api/leads/${lead!.id}`).send({ email: 'a@example.test' })).status).toBe(200);
      expect((await api.patch(`/api/leads/${lead!.id}`).send({ documento: CPF })).status).toBe(200);
      expect((await api.patch(`/api/leads/${lead!.id}`).send({ documento: CNPJ })).status).toBe(429);
      // A busca tem contador próprio: o limite do documento esgotado não a bloqueia.
      expect((await api.post('/api/leads/busca-documento').send({ documento: CPF })).status).toBe(200);
      expect((await api.patch(`/api/leads/${lead!.id}`).send({ email: 'b@example.test' })).status).toBe(200);
    } finally {
      await outro.limpar();
    }
  });

  it('busca por documento tem limite próprio: buscar várias vezes não gasta o limite do revelar', async () => {
    const outro = new Ambiente({ limites: { documentoPorMinuto: 2, buscaDocumentoPorMinuto: 3 } });
    try {
      const { admin, contaId, funil } = await outro.criarConta();
      const { webhook } = await outro.criarConexao(admin, funil.id);
      await outro.webhook(webhook, mensagemTexto('5511987650001', 'oi'));
      const { data: lead } = await outro.admin.from('leads').select('id').eq('conta_id', contaId).single();
      const api = outro.api(admin);
      expect((await api.patch(`/api/leads/${lead!.id}`).send({ documento: CPF })).status).toBe(200);
      for (let i = 0; i < 3; i++) {
        expect((await api.post('/api/leads/busca-documento').send({ documento: CPF })).body).toEqual({ leadId: lead!.id });
      }
      expect((await api.post('/api/leads/busca-documento').send({ documento: CPF })).status).toBe(429);
      // O revelar ainda tem a vaga dele (o PATCH com documento gastou 1 de 2).
      expect((await api.post(`/api/leads/${lead!.id}/documento/revelar`)).status).toBe(200);
      expect((await api.post(`/api/leads/${lead!.id}/documento/revelar`)).status).toBe(429);
    } finally {
      await outro.limpar();
    }
  });

  it('quem não vê a conversa do lead não edita a ficha (404)', async () => {
    const { lead1, semAcesso } = await cenario();
    expect((await amb.api(semAcesso).patch(`/api/leads/${lead1}`).send({ email: 'x@example.test' })).status).toBe(404);
    expect((await amb.api(semAcesso).post(`/api/leads/${lead1}/telefones`).send({ numero: '11 3333-4444' })).status).toBe(404);
    expect((await amb.api(semAcesso).post(`/api/leads/${lead1}/anotacoes`).send({ texto: 'x' })).status).toBe(404);
  });

  it('telefones extras: adiciona, altera, remove, com evento; repetido é 409', async () => {
    const { lead1, lead2, comAcesso } = await cenario();
    const api = amb.api(comAcesso);
    const novo = await api.post(`/api/leads/${lead1}/telefones`).send({ numero: '(11) 3333-4444', rotulo: 'Trabalho' });
    expect(novo.status).toBe(201);
    expect(novo.body).toMatchObject({ numero: '551133334444', rotulo: 'Trabalho', lead_id: lead1 });

    const repetido = await api.post(`/api/leads/${lead1}/telefones`).send({ numero: '11 3333-4444' });
    expect(repetido.status).toBe(409);
    expect(repetido.body.erro.mensagem).toBe('Este telefone já está na ficha.');
    expect((await api.post(`/api/leads/${lead1}/telefones`).send({ numero: '12' })).status).toBe(422);

    const alterado = await api.patch(`/api/leads/${lead1}/telefones/${novo.body.id}`).send({ rotulo: 'Recado' });
    expect(alterado.status).toBe(200);
    expect(alterado.body).toMatchObject({ numero: '551133334444', rotulo: 'Recado' });

    // Telefone de outro lead pela URL deste: 404.
    expect((await api.delete(`/api/leads/${lead2}/telefones/${novo.body.id}`)).status).toBe(404);
    expect((await api.delete(`/api/leads/${lead1}/telefones/${novo.body.id}`)).status).toBe(204);

    expect((await eventos(lead1)).map((e) => e.tipo)).toEqual(['telefone_adicionado', 'telefone_alterado', 'telefone_removido']);
  });

  it('anotações: autor edita e apaga; admin apaga a de outro mas não edita; outro atendente não mexe', async () => {
    const { contaId, lead1, admin, comAcesso } = await cenario();
    const conexao = (await amb.admin.from('conexoes').select('id').eq('conta_id', contaId).single()).data!.id;
    const colega: Usuario = await amb.criarMembro(contaId, 'Atendente', [conexao]);

    const nota = await amb.api(comAcesso).post(`/api/leads/${lead1}/anotacoes`).send({ texto: '  Prefere contato à tarde.  ' });
    expect(nota.status).toBe(201);
    expect(nota.body).toMatchObject({ texto: 'Prefere contato à tarde.', autor_id: comAcesso.id, editado_em: null });

    const editada = await amb.api(comAcesso).patch(`/api/leads/${lead1}/anotacoes/${nota.body.id}`).send({ texto: 'De manhã.' });
    expect(editada.status).toBe(200);
    expect(editada.body.texto).toBe('De manhã.');
    expect(editada.body.editado_em).not.toBeNull();

    const adminEdita = await amb.api(admin).patch(`/api/leads/${lead1}/anotacoes/${nota.body.id}`).send({ texto: 'x' });
    expect(adminEdita.status).toBe(403);
    expect(adminEdita.body.erro.mensagem).toBe('Só quem escreveu a anotação pode editá-la.');
    expect((await amb.api(colega).delete(`/api/leads/${lead1}/anotacoes/${nota.body.id}`)).status).toBe(403);
    expect((await amb.api(admin).post(`/api/leads/${lead1}/anotacoes`).send({ texto: 'a'.repeat(5001) })).status).toBe(422);
    expect((await amb.api(admin).post(`/api/leads/${lead1}/anotacoes`).send({ texto: '   ' })).status).toBe(422);

    expect((await amb.api(admin).delete(`/api/leads/${lead1}/anotacoes/${nota.body.id}`)).status).toBe(204);
    expect((await eventos(lead1)).map((e) => [e.tipo, e.usuario_id])).toEqual([
      ['anotacao_adicionada', comAcesso.id],
      ['anotacao_editada', comAcesso.id],
      ['anotacao_apagada', admin.id],
    ]);
  });
});
