import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const CPF = '52998224725';
const CPF_FORMATADO = '529.982.247-25';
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
    const comAcesso = await amb.criarMembro(contaId, 'atendente', [conexao.id]);
    const semAcesso = await amb.criarMembro(contaId, 'atendente');
    return { admin, contaId, funil, lead1: leads![0]!.id, lead2: leads![1]!.id, comAcesso, semAcesso };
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
      documento_mascarado: '***.982.247-**',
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
      { documento: '529.982.247-24' },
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
    expect(cnpj.body.documento_mascarado).toBe('**.222.333/****-**');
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

  it('busca por documento devolve só o id, e só de lead visível', async () => {
    const { lead1, admin, comAcesso, semAcesso } = await cenario();
    await amb.api(admin).patch(`/api/leads/${lead1}`).send({ documento: CPF });

    const r = await amb.api(comAcesso).post('/api/leads/busca-documento').send({ documento: CPF_FORMATADO });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ leadId: lead1 });
    expect((await amb.api(semAcesso).post('/api/leads/busca-documento').send({ documento: CPF })).body).toEqual({ leadId: null });
    expect((await amb.api(admin).post('/api/leads/busca-documento').send({ documento: '11144477735' })).body).toEqual({ leadId: null });
    expect((await amb.api(admin).post('/api/leads/busca-documento').send({ documento: '123' })).status).toBe(422);
  });

  it('pela RLS, o front não lê o documento, só a máscara', async () => {
    const { lead1, admin } = await cenario();
    await amb.api(admin).patch(`/api/leads/${lead1}`).send({ documento: CPF });
    const cliente = amb.clienteDe(admin);
    const proibido = await cliente.from('leads').select('id, documento').eq('id', lead1);
    expect(proibido.error?.code).toBe('42501');
    const tudo = await cliente.from('leads').select('*').eq('id', lead1);
    expect(tudo.error?.code).toBe('42501');
    const mascara = await cliente.from('leads').select('id, documento_mascarado').eq('id', lead1).single();
    expect(mascara.data?.documento_mascarado).toBe('***.982.247-**');
    // Filtro pela coluna também é negado (nada de adivinhar o CPF pelo PostgREST).
    const filtro = await cliente.from('leads').select('id').eq('documento', CPF);
    expect(filtro.error?.code).toBe('42501');

    const mover = await amb.api(admin).post(`/api/leads/${lead1}/mover`).send({
      etapaId: (await amb.admin.from('leads').select('etapa_id').eq('id', lead1).single()).data!.etapa_id,
    });
    expect(mover.body).not.toHaveProperty('documento');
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
    const colega: Usuario = await amb.criarMembro(contaId, 'atendente', [conexao]);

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
