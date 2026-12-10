import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente, mensagemTexto } from './ambiente.js';

const TELEFONE = '5511987654321';
const MAXIMO = 999_999_999_999.99;

describe('card do negócio: produtos, itens, atividades e campos adicionais', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  async function cenario() {
    const base = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(base.admin, base.funil.id);
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'oi'));
    const { data: lead } = await amb.admin.from('leads').select('id').eq('conta_id', base.contaId).single();
    const etapas = [...base.funil.etapas].sort((a, b) => a.posicao - b.posicao);
    const negocio = await amb.negocioDoLead(lead!.id);
    return { ...base, conexao, etapas, leadId: lead!.id, negocioId: negocio.id };
  }

  async function negocio(id: string) {
    const { data } = await amb.admin.from('negocios').select('valor, valor_manual, numero').eq('id', id).single();
    return data!;
  }

  it('produtos: criar, nome repetido, editar, arquivar, excluir em uso; permissão e outra conta', async () => {
    const { admin, contaId, negocioId } = await cenario();
    const api = amb.api(admin);

    const p = await api.post('/api/produtos').send({ nome: '  Plano anual ', preco: 1200.5 });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect(p.body).toMatchObject({ conta_id: contaId, nome: 'Plano anual', preco: 1200.5, arquivado_em: null });

    const repetido = await api.post('/api/produtos').send({ nome: 'PLANO ANUAL', preco: 1 });
    expect([repetido.status, repetido.body.erro.codigo]).toEqual([409, 'nome_repetido']);
    for (const corpo of [{ nome: 'x', preco: 1.234 }, { nome: 'x', preco: -1 }, { nome: ' ', preco: 1 }, { nome: 'x' }, { nome: 'x', preco: MAXIMO + 1 }]) {
      const r = await api.post('/api/produtos').send(corpo);
      expect([r.status, r.body.erro.codigo], JSON.stringify(corpo)).toEqual([422, 'corpo_invalido']);
    }

    // Mudar o preço do catálogo não mexe no item já lançado.
    const item = await api.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: p.body.id });
    expect(item.status).toBe(201);
    const editado = await api.patch(`/api/produtos/${p.body.id}`).send({ nome: 'Plano anual 2026', preco: 1500 });
    expect(editado.body).toMatchObject({ nome: 'Plano anual 2026', preco: 1500 });
    expect((await amb.admin.from('negocio_itens').select('preco').eq('id', item.body.id).single()).data!.preco).toBe(1200.5);
    expect((await api.patch(`/api/produtos/${p.body.id}`).send({})).status).toBe(422);

    // Em uso: não exclui; arquiva. Arquivado libera o nome; desarquivar com nome tomado → 409.
    const exc = await api.delete(`/api/produtos/${p.body.id}`);
    expect([exc.status, exc.body.erro.codigo]).toEqual([409, 'produto_em_uso']);
    const arq = await api.patch(`/api/produtos/${p.body.id}`).send({ arquivado: true });
    expect(arq.body.arquivado_em).not.toBeNull();
    const mesmoNome = await api.post('/api/produtos').send({ nome: 'Plano anual 2026', preco: 10 });
    expect(mesmoNome.status).toBe(201);
    const desarq = await api.patch(`/api/produtos/${p.body.id}`).send({ arquivado: false });
    expect([desarq.status, desarq.body.erro.codigo]).toEqual([409, 'nome_repetido']);

    // Sem itens: exclui.
    expect((await api.delete(`/api/produtos/${mesmoNome.body.id}`)).status).toBe(204);
    expect((await api.delete(`/api/produtos/${mesmoNome.body.id}`)).status).toBe(404);

    // Outra conta: 404. Sem produtos.gerenciar (Atendente): 403.
    const outra = await amb.criarConta();
    expect((await amb.api(outra.admin).patch(`/api/produtos/${p.body.id}`).send({ preco: 1 })).status).toBe(404);
    expect((await amb.api(outra.admin).delete(`/api/produtos/${p.body.id}`)).status).toBe(404);
    const atendente = await amb.criarMembro(contaId, 'Atendente');
    const negado = await amb.api(atendente).post('/api/produtos').send({ nome: 'y', preco: 1 });
    expect([negado.status, negado.body.erro.codigo]).toEqual([403, 'proibido']);
    const gestor = await amb.criarMembro(contaId, await amb.criarCargo(contaId, 'Gestor de produtos', ['produtos.gerenciar']));
    expect((await amb.api(gestor).post('/api/produtos').send({ nome: 'y', preco: 1 })).status).toBe(201);
  });

  it('itens e valor: soma automática, manual, usar soma, validações e numeração', async () => {
    const { admin, leadId, etapas, negocioId } = await cenario();
    const api = amb.api(admin);
    const outra = await amb.criarConta();
    const a = (await api.post('/api/produtos').send({ nome: 'A', preco: 100 })).body;
    const b = (await api.post('/api/produtos').send({ nome: 'B', preco: 10.5 })).body;
    const deOutra = (await amb.api(outra.admin).post('/api/produtos').send({ nome: 'A', preco: 1 })).body;

    expect(await negocio(negocioId)).toMatchObject({ valor: null, valor_manual: false });

    // Preço copiado do catálogo; quantidade padrão 1; a soma vai para o valor.
    const ia = await api.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: a.id });
    expect(ia.status, JSON.stringify(ia.body)).toBe(201);
    expect(ia.body).toMatchObject({ negocio_id: negocioId, produto_id: a.id, quantidade: 1, preco: 100 });
    expect(await negocio(negocioId)).toMatchObject({ valor: 100, valor_manual: false });

    // Mesmo produto de novo: soma a quantidade no item existente.
    const de2 = await api.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: a.id, quantidade: 2 });
    expect(de2.status).toBe(200);
    expect(de2.body).toMatchObject({ id: ia.body.id, quantidade: 3, preco: 100 });
    const ib = await api.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: b.id, quantidade: 2, preco: 9.99 });
    expect(ib.body).toMatchObject({ quantidade: 2, preco: 9.99 });
    expect((await negocio(negocioId)).valor).toBe(319.98);

    const pi = await api.patch(`/api/negocio-itens/${ib.body.id}`).send({ quantidade: 1, preco: 20 });
    expect(pi.body).toMatchObject({ quantidade: 1, preco: 20 });
    expect((await negocio(negocioId)).valor).toBe(320);

    // Validações.
    for (const corpo of [
      { produtoId: a.id, quantidade: 0 },
      { produtoId: a.id, quantidade: 1.5 },
      { produtoId: a.id, preco: 1.234 },
      { produtoId: 'x' },
    ]) {
      const r = await api.post(`/api/negocios/${negocioId}/itens`).send(corpo);
      expect([r.status, r.body.erro.codigo], JSON.stringify(corpo)).toEqual([422, 'corpo_invalido']);
    }
    const produtoOutra = await api.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: deOutra.id });
    expect([produtoOutra.status, produtoOutra.body.erro.codigo]).toEqual([422, 'produto_invalido']);
    const arquivado = (await api.post('/api/produtos').send({ nome: 'C', preco: 1 })).body;
    await api.patch(`/api/produtos/${arquivado.id}`).send({ arquivado: true });
    const doArquivado = await api.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: arquivado.id });
    expect([doArquivado.status, doArquivado.body.erro.codigo]).toEqual([422, 'produto_invalido']);
    const qtdGrande = await api.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: a.id, quantidade: 99_999 });
    expect([qtdGrande.status, qtdGrande.body.erro.codigo]).toEqual([422, 'quantidade_grande']);
    // Total além de numeric(14,2).
    const caro = (await api.post('/api/produtos').send({ nome: 'Caro', preco: MAXIMO })).body;
    const estouro = await api.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: caro.id });
    expect([estouro.status, estouro.body.erro.codigo]).toEqual([422, 'valor_grande']);
    const estouroPatch = await api.patch(`/api/negocio-itens/${ib.body.id}`).send({ quantidade: 99_999, preco: MAXIMO });
    expect([estouroPatch.status, estouroPatch.body.erro.codigo]).toEqual([422, 'valor_grande']);
    expect((await api.patch(`/api/negocio-itens/${ib.body.id}`).send({})).status).toBe(422);
    expect((await negocio(negocioId)).valor).toBe(320);

    // Valor editado à mão: manual; a soma deixa de sobrescrever.
    const manual = await api.patch(`/api/negocios/${negocioId}`).send({ valor: 50 });
    expect(manual.body).toMatchObject({ valor: 50, valor_manual: true });
    await api.patch(`/api/negocio-itens/${ib.body.id}`).send({ quantidade: 3 });
    expect(await negocio(negocioId)).toMatchObject({ valor: 50, valor_manual: true });
    // Só o título não mexe no modo.
    expect((await api.patch(`/api/negocios/${negocioId}`).send({ titulo: 'Proposta' })).body.valor_manual).toBe(true);

    // Usar soma: volta para automático e recalcula.
    const soma = await api.post(`/api/negocios/${negocioId}/usar-soma`).send({});
    expect(soma.status).toBe(200);
    expect(soma.body).toEqual({ valor: 360 });
    expect(await negocio(negocioId)).toMatchObject({ valor: 360, valor_manual: false });

    // Remover itens: sem itens o valor fica; usar soma sem itens → 409 sem_itens.
    expect((await api.delete(`/api/negocio-itens/${ib.body.id}`)).status).toBe(204);
    expect((await negocio(negocioId)).valor).toBe(300);
    expect((await api.delete(`/api/negocio-itens/${ia.body.id}`)).status).toBe(204);
    expect((await api.delete(`/api/negocio-itens/${ia.body.id}`)).status).toBe(404);
    expect((await negocio(negocioId)).valor).toBe(300);
    const semItens = await api.post(`/api/negocios/${negocioId}/usar-soma`).send({});
    expect([semItens.status, semItens.body.erro.codigo]).toEqual([409, 'sem_itens']);

    // Negócio criado com valor nasce manual; numeração por conta, em sequência.
    const { numero } = await negocio(negocioId);
    expect(numero).toBeGreaterThanOrEqual(1);
    const novo = await api.post('/api/negocios').send({ leadId, etapaId: etapas[0]!.id, valor: 10 });
    expect(novo.body).toMatchObject({ numero: numero + 1, valor: 10, valor_manual: true });
    await api.post(`/api/negocios/${novo.body.id}/itens`).send({ produtoId: a.id });
    expect((await negocio(novo.body.id)).valor).toBe(10);
    const semValor = await api.post('/api/negocios').send({ leadId, etapaId: etapas[0]!.id });
    expect(semValor.body).toMatchObject({ numero: numero + 2, valor: null, valor_manual: false });
    // Excluir não devolve o número.
    await api.delete(`/api/negocios/${semValor.body.id}`);
    const depois = await api.post('/api/negocios').send({ leadId, etapaId: etapas[0]!.id });
    expect(depois.body.numero).toBe(numero + 3);

    // Outra conta: 404.
    const oa = amb.api(outra.admin);
    expect((await oa.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: deOutra.id })).status).toBe(404);
    expect((await oa.post(`/api/negocios/${negocioId}/usar-soma`).send({})).status).toBe(404);
    const item = (await api.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: a.id })).body;
    expect((await oa.patch(`/api/negocio-itens/${item.id}`).send({ quantidade: 2 })).status).toBe(404);
    expect((await oa.delete(`/api/negocio-itens/${item.id}`)).status).toBe(404);
  });

  it('atividades: responsável padrão e da conta, feita/não feita, apagar', async () => {
    const { admin, contaId, conexao, negocioId } = await cenario();
    const api = amb.api(admin);
    const vence = '2026-12-20T14:00:00-03:00';

    const at = await api.post(`/api/negocios/${negocioId}/atividades`).send({ titulo: '  Ligar ', venceEm: vence });
    expect(at.status, JSON.stringify(at.body)).toBe(201);
    expect(at.body).toMatchObject({ negocio_id: negocioId, titulo: 'Ligar', responsavel_id: admin.id, criado_por: admin.id, feita_em: null });
    expect(new Date(at.body.vence_em).toISOString()).toBe('2026-12-20T17:00:00.000Z');

    const colega = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const outra = await amb.criarConta();
    const comColega = await api.post(`/api/negocios/${negocioId}/atividades`).send({ titulo: 'Visita', venceEm: vence, responsavelId: colega.id });
    expect(comColega.body.responsavel_id).toBe(colega.id);
    const semResp = await api.post(`/api/negocios/${negocioId}/atividades`).send({ titulo: 'E-mail', venceEm: vence, responsavelId: null });
    expect(semResp.body.responsavel_id).toBeNull();
    const deFora = await api.post(`/api/negocios/${negocioId}/atividades`).send({ titulo: 'x', venceEm: vence, responsavelId: outra.admin.id });
    expect([deFora.status, deFora.body.erro.codigo]).toEqual([422, 'responsavel_invalido']);
    for (const corpo of [{ titulo: '', venceEm: vence }, { titulo: 'x'.repeat(201), venceEm: vence }, { titulo: 'x', venceEm: '2026-12-20' }, { titulo: 'x' }]) {
      const r = await api.post(`/api/negocios/${negocioId}/atividades`).send(corpo);
      expect([r.status, r.body.erro.codigo], JSON.stringify(corpo)).toEqual([422, 'corpo_invalido']);
    }

    // Colega (Atendente com o número) conclui: feita_por é ele; concluir de novo não troca; false limpa.
    const feita = await amb.api(colega).patch(`/api/negocio-atividades/${at.body.id}`).send({ feita: true });
    expect(feita.status).toBe(200);
    expect(feita.body.feita_por).toBe(colega.id);
    expect(feita.body.feita_em).not.toBeNull();
    const deNovo = await api.patch(`/api/negocio-atividades/${at.body.id}`).send({ feita: true });
    expect(deNovo.body).toMatchObject({ feita_por: colega.id, feita_em: feita.body.feita_em });
    const desfeita = await api.patch(`/api/negocio-atividades/${at.body.id}`).send({ feita: false, titulo: 'Ligar de novo', responsavelId: colega.id });
    expect(desfeita.body).toMatchObject({ feita_em: null, feita_por: null, titulo: 'Ligar de novo', responsavel_id: colega.id });
    const respFora = await api.patch(`/api/negocio-atividades/${at.body.id}`).send({ responsavelId: outra.admin.id });
    expect([respFora.status, respFora.body.erro.codigo]).toEqual([422, 'responsavel_invalido']);
    expect((await api.patch(`/api/negocio-atividades/${at.body.id}`).send({})).status).toBe(422);

    expect((await amb.api(outra.admin).patch(`/api/negocio-atividades/${at.body.id}`).send({ feita: true })).status).toBe(404);
    expect((await amb.api(outra.admin).post(`/api/negocios/${negocioId}/atividades`).send({ titulo: 'x', venceEm: vence })).status).toBe(404);
    expect((await api.delete(`/api/negocio-atividades/${at.body.id}`)).status).toBe(204);
    expect((await api.delete(`/api/negocio-atividades/${at.body.id}`)).status).toBe(404);
  });

  it('lead invisível → 404; sem negocios.editar → 403', async () => {
    const { admin, contaId, funil, negocioId } = await cenario();
    const api = amb.api(admin);
    const p = (await api.post('/api/produtos').send({ nome: 'A', preco: 1 })).body;
    const item = (await api.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: p.id })).body;
    const at = (await api.post(`/api/negocios/${negocioId}/atividades`).send({ titulo: 'x', venceEm: '2026-12-20T10:00:00Z' })).body;
    const campo = (await api.post(`/api/funis/${funil.id}/campos`).send({ nome: 'Origem', tipo: 'texto' })).body;

    // Atendente sem o número: não vê o lead.
    const cego = amb.api(await amb.criarMembro(contaId, 'Atendente'));
    for (const r of [
      await cego.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: p.id }),
      await cego.patch(`/api/negocio-itens/${item.id}`).send({ quantidade: 2 }),
      await cego.delete(`/api/negocio-itens/${item.id}`),
      await cego.post(`/api/negocios/${negocioId}/usar-soma`).send({}),
      await cego.post(`/api/negocios/${negocioId}/atividades`).send({ titulo: 'x', venceEm: '2026-12-20T10:00:00Z' }),
      await cego.patch(`/api/negocio-atividades/${at.id}`).send({ feita: true }),
      await cego.delete(`/api/negocio-atividades/${at.id}`),
      await cego.put(`/api/negocios/${negocioId}/campos/${campo.id}`).send({ valor: 'x' }),
    ]) {
      expect(r.status, JSON.stringify(r.body)).toBe(404);
    }

    // Vê o funil mas sem negocios.editar.
    const leitor = amb.api(await amb.criarMembro(contaId, await amb.criarCargo(contaId, 'Leitor', ['funil.ver'])));
    for (const r of [
      await leitor.post(`/api/negocios/${negocioId}/itens`).send({ produtoId: p.id }),
      await leitor.post(`/api/negocios/${negocioId}/usar-soma`).send({}),
      await leitor.post(`/api/negocios/${negocioId}/atividades`).send({ titulo: 'x', venceEm: '2026-12-20T10:00:00Z' }),
      await leitor.put(`/api/negocios/${negocioId}/campos/${campo.id}`).send({ valor: 'x' }),
      await leitor.post(`/api/funis/${randomUUID()}/campos`).send({ nome: 'x', tipo: 'texto' }),
    ]) {
      expect([r.status, r.body.erro.codigo]).toEqual([403, 'proibido']);
    }
  });

  it('campos do funil: criar, validar, editar, ordenar, excluir; valores por tipo e só do funil atual', async () => {
    const { admin, leadId, funil, negocioId } = await cenario();
    const api = amb.api(admin);
    const base = `/api/funis/${funil.id}/campos`;

    const texto = await api.post(base).send({ nome: 'Origem', tipo: 'texto' });
    expect(texto.status, JSON.stringify(texto.body)).toBe(201);
    expect(texto.body).toMatchObject({ funil_id: funil.id, nome: 'Origem', tipo: 'texto', opcoes: null, posicao: 1 });
    const numero = (await api.post(base).send({ nome: 'Área (m²)', tipo: 'numero' })).body;
    const data = (await api.post(base).send({ nome: 'Previsão', tipo: 'data' })).body;
    const lista = (await api.post(base).send({ nome: 'Plano', tipo: 'lista', opcoes: [' Básico ', 'Pro'] })).body;
    const simNao = (await api.post(base).send({ nome: 'Indicação', tipo: 'sim_nao' })).body;
    expect(lista).toMatchObject({ opcoes: ['Básico', 'Pro'], posicao: 4 });
    expect(simNao.posicao).toBe(5);

    const rep = await api.post(base).send({ nome: 'origem', tipo: 'numero' });
    expect([rep.status, rep.body.erro.codigo]).toEqual([409, 'nome_repetido']);
    expect((await api.post(base).send({ nome: 'L', tipo: 'lista' })).body.erro.codigo).toBe('opcoes_invalidas');
    expect((await api.post(base).send({ nome: 'T', tipo: 'texto', opcoes: ['a'] })).body.erro.codigo).toBe('opcoes_invalidas');
    for (const corpo of [{ nome: 'L', tipo: 'lista', opcoes: ['a', 'a'] }, { nome: 'L', tipo: 'lista', opcoes: [] }, { nome: 'X', tipo: 'cor' }, { nome: 'x'.repeat(61), tipo: 'texto' }]) {
      const r = await api.post(base).send(corpo);
      expect([r.status, r.body.erro.codigo], JSON.stringify(corpo)).toEqual([422, 'corpo_invalido']);
    }
    expect((await api.post(`/api/funis/${randomUUID()}/campos`).send({ nome: 'x', tipo: 'texto' })).status).toBe(404);

    // Editar: tipo imutável; opções só em lista; nome repetido.
    const tipo = await api.patch(`/api/funil-campos/${texto.body.id}`).send({ tipo: 'numero' });
    expect([tipo.status, tipo.body.erro.codigo]).toEqual([422, 'tipo_imutavel']);
    expect((await api.patch(`/api/funil-campos/${texto.body.id}`).send({ tipo: 'texto', nome: 'Canal' })).body.nome).toBe('Canal');
    expect((await api.patch(`/api/funil-campos/${texto.body.id}`).send({ opcoes: ['a'] })).body.erro.codigo).toBe('opcoes_invalidas');
    expect((await api.patch(`/api/funil-campos/${texto.body.id}`).send({ nome: 'PLANO' })).body.erro.codigo).toBe('nome_repetido');

    // Ordem: exatamente os campos do funil.
    const ids = [simNao.id, lista.id, data.id, numero.id, texto.body.id];
    for (const errado of [ids.slice(1), [...ids, randomUUID()], [ids[0], ...ids.slice(0, 4)]]) {
      const r = await api.put(`${base}/ordem`).send({ ids: errado });
      expect([r.status, r.body.erro.codigo]).toEqual([422, 'ordem_invalida']);
    }
    const ordem = await api.put(`${base}/ordem`).send({ ids });
    expect(ordem.status).toBe(200);
    expect(ordem.body.map((c: { id: string }) => c.id)).toEqual(ids);

    // Valores por tipo.
    const put = (campoId: string, valor: unknown) => api.put(`/api/negocios/${negocioId}/campos/${campoId}`).send({ valor });
    const okT = await put(texto.body.id, '  Instagram ');
    expect(okT.status, JSON.stringify(okT.body)).toBe(200);
    expect(okT.body).toMatchObject({ negocio_id: negocioId, campo_id: texto.body.id, valor: 'Instagram', atualizado_por: admin.id });
    expect((await put(numero.id, 12.5)).body.valor).toBe(12.5);
    expect((await put(data.id, '2026-02-28')).body.valor).toBe('2026-02-28');
    expect((await put(lista.id, 'Pro')).body.valor).toBe('Pro');
    expect((await put(simNao.id, false)).body.valor).toBe(false);
    for (const [campoId, valor] of [
      [texto.body.id, 'x'.repeat(1001)],
      [texto.body.id, 3],
      [numero.id, '12'],
      [data.id, '2026-02-30'],
      [data.id, '28/02/2026'],
      [lista.id, 'Enterprise'],
      [simNao.id, 'sim'],
    ] as const) {
      const r = await put(campoId, valor);
      expect([r.status, r.body.erro.codigo], `${campoId} ${String(valor)}`).toEqual([422, 'valor_invalido']);
    }
    expect((await put(texto.body.id, { a: 1 })).status).toBe(422);
    const contar = async () => (await amb.admin.from('negocio_campo_valores').select('campo_id').eq('negocio_id', negocioId)).data!.length;
    expect(await contar()).toBe(5);
    // null e '' apagam.
    expect((await put(texto.body.id, '')).body).toEqual({ negocio_id: negocioId, campo_id: texto.body.id, valor: null });
    expect((await put(numero.id, null)).body.valor).toBeNull();
    expect(await contar()).toBe(3);
    expect((await put(randomUUID(), 'x')).status).toBe(404);

    // Campo de outro funil (da mesma conta): recusado. Outra conta: 404.
    const outroFunil = (await api.post('/api/funis').send({ nome: 'Pós-venda' })).body;
    const campoOutro = (await api.post(`/api/funis/${outroFunil.id}/campos`).send({ nome: 'NPS', tipo: 'numero' })).body;
    const recusado = await put(campoOutro.id, 9);
    expect([recusado.status, recusado.body.erro.codigo]).toEqual([422, 'campo_de_outro_funil']);
    const noOutro = await api.post('/api/negocios').send({ leadId, etapaId: outroFunil.etapas[0].id });
    expect((await api.put(`/api/negocios/${noOutro.body.id}/campos/${campoOutro.id}`).send({ valor: 9 })).status).toBe(200);
    expect((await api.put(`/api/negocios/${noOutro.body.id}/campos/${lista.id}`).send({ valor: 'Pro' })).body.erro.codigo).toBe('campo_de_outro_funil');
    const outra = await amb.criarConta();
    expect((await amb.api(outra.admin).patch(`/api/funil-campos/${lista.id}`).send({ nome: 'x' })).status).toBe(404);
    expect((await amb.api(outra.admin).post(`${base}`).send({ nome: 'x', tipo: 'texto' })).status).toBe(404);
    expect((await amb.api(outra.admin).put(`/api/negocios/${negocioId}/campos/${lista.id}`).send({ valor: 'Pro' })).status).toBe(404);

    // Tirar a opção não apaga o valor gravado; excluir o campo apaga os valores.
    expect((await api.patch(`/api/funil-campos/${lista.id}`).send({ opcoes: ['Básico'] })).body.opcoes).toEqual(['Básico']);
    expect((await amb.admin.from('negocio_campo_valores').select('valor').eq('campo_id', lista.id).single()).data!.valor).toBe('Pro');
    expect((await api.delete(`/api/funil-campos/${lista.id}`)).status).toBe(204);
    expect((await amb.admin.from('negocio_campo_valores').select('valor').eq('campo_id', lista.id)).data).toEqual([]);
    expect((await api.delete(`/api/funil-campos/${lista.id}`)).status).toBe(404);
  });
});
