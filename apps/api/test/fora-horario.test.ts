import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MENSAGEM_FORA_HORARIO_PADRAO } from '../src/fora-horario.js';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const TELEFONE = '5511955551234';

/** Dia da semana de hoje em Brasília (0 = domingo). */
function hojeBrasilia(): number {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })).getDay();
}

describe('resposta automática fora do horário', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  /** Fechado agora: a única faixa é daqui a 3 dias, 08:00–09:00. */
  const diaFechado = () => (hojeBrasilia() + 3) % 7;

  async function horario(admin: Usuario, faixas: { diaSemana: number; inicio: string; fim: string }[]) {
    const r = await amb.api(admin).put('/api/horario-comercial').send({ faixas });
    expect(r.status).toBe(200);
  }

  async function ligar(admin: Usuario, mensagem = MENSAGEM_FORA_HORARIO_PADRAO, ativo = true) {
    const r = await amb.api(admin).put('/api/resposta-fora-horario').send({ ativo, mensagem });
    expect(r.status).toBe(200);
    return r;
  }

  async function cenario({ fechado = true, ativo = true } = {}) {
    const base = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(base.admin, base.funil.id);
    await horario(
      base.admin,
      fechado ? [{ diaSemana: diaFechado(), inicio: '08:00', fim: '09:00' }] : [{ diaSemana: hojeBrasilia(), inicio: '00:00', fim: '24:00' }],
    );
    if (ativo) await ligar(base.admin);
    return { ...base, webhook, conexao };
  }

  async function mensagensDaConta(contaId: string) {
    const { data } = await amb.admin
      .from('mensagens')
      .select('id, origem, direcao, status, texto, enviado_por, conversa_id, criado_em')
      .eq('conta_id', contaId)
      .order('criado_em');
    return data!;
  }

  it('fechado: responde uma vez por período, sem mexer em não lidas, responsável e funil', async () => {
    const { contaId, webhook } = await cenario();
    const r = await amb.webhook(webhook, mensagemTexto(TELEFONE, 'oi, tem alguém?', { pushName: 'Maria Silva' }));
    expect(r.status).toBe(200);

    const esperado = `Olá, Maria! Nosso horário de atendimento já encerrou. Voltamos ${DIAS[diaFechado()]} às 8h e respondemos assim que possível.`;
    expect(amb.fake.enviosTexto).toEqual([{ numero: TELEFONE, texto: esperado }]);
    const msgs = await mensagensDaConta(contaId);
    const resposta = msgs.find((m) => m.origem === 'fora_horario')!;
    expect(resposta).toMatchObject({ direcao: 'saida', status: 'enviada', texto: esperado, enviado_por: null });

    const { data: conversa } = await amb.admin
      .from('conversas')
      .select('id, nao_lidas, responsavel_id, lead_id')
      .eq('conta_id', contaId)
      .single();
    expect(conversa).toMatchObject({ nao_lidas: 1, responsavel_id: null });
    const { data: previa } = await amb.admin
      .from('conversa_previas')
      .select('previa, aguardando_resposta')
      .eq('conversa_id', conversa!.id)
      .single();
    expect(previa!.previa).toBe(esperado);
    // Resposta automática não é resposta de pessoa: a conversa continua em "Aguardando resposta".
    expect(previa!.aguardando_resposta).toBe(true);
    const { data: movs } = await amb.admin.from('lead_movimentos').select('motivo').eq('lead_id', conversa!.lead_id);
    expect(movs).toEqual([{ motivo: 'entrada' }]);

    // Outras mensagens no mesmo período: nada novo.
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'alô'));
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'alô??'));
    expect(amb.fake.enviosTexto).toHaveLength(1);
    expect((await mensagensDaConta(contaId)).filter((m) => m.origem === 'fora_horario')).toHaveLength(1);
  });

  it('mensagens simultâneas do lead geram uma resposta só', async () => {
    const { contaId, admin, webhook } = await cenario({ ativo: false });
    // Lead e conversa já existem (a opção estava desligada); as quatro chegam juntas na mesma conversa.
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'primeira'));
    await ligar(admin);

    await Promise.all(
      [1, 2, 3, 4].map((i) => request(amb.app).post(webhook).send(mensagemTexto(TELEFONE, `mensagem ${i}`))),
    );
    await amb.aguardarTarefas();
    expect(amb.fake.enviosTexto).toHaveLength(1);
    expect((await mensagensDaConta(contaId)).filter((m) => m.origem === 'fora_horario')).toHaveLength(1);
  });

  it('não responde se um atendente já respondeu no período', async () => {
    const { contaId, admin, webhook } = await cenario({ ativo: false });
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'oi'));
    const { data: conversa } = await amb.admin.from('conversas').select('id').eq('conta_id', contaId).single();
    const r = await amb.api(admin).post(`/api/conversas/${conversa!.id}/mensagens`).send({ texto: 'Oi! Já te atendo.' });
    expect(r.status).toBe(201);

    await ligar(admin);
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'obrigada'));
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['Oi! Já te atendo.']);
    expect((await mensagensDaConta(contaId)).some((m) => m.origem === 'fora_horario')).toBe(false);
  });

  it('aberto, desligado ou sem faixas: não responde', async () => {
    const aberto = await cenario({ fechado: false });
    await amb.webhook(aberto.webhook, mensagemTexto(TELEFONE, 'oi'));

    const desligado = await cenario({ ativo: false });
    await amb.webhook(desligado.webhook, mensagemTexto('5511955550002', 'oi'));

    const semFaixas = await amb.criarConta();
    const cx = await amb.criarConexao(semFaixas.admin, semFaixas.funil.id);
    await ligar(semFaixas.admin);
    await amb.webhook(cx.webhook, mensagemTexto('5511955550003', 'oi'));

    expect(amb.fake.enviosTexto).toEqual([]);
    for (const contaId of [aberto.contaId, desligado.contaId, semFaixas.contaId]) {
      expect((await mensagensDaConta(contaId)).some((m) => m.origem === 'fora_horario')).toBe(false);
    }
  });

  it('eco do celular e reação não disparam a resposta', async () => {
    const { admin, webhook } = await cenario({ ativo: false });
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'oi', { id: 'LEAD-1' }));
    await ligar(admin);
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'resposta pelo celular', { fromMe: true }));
    await amb.webhook(webhook, {
      event: 'messages.upsert',
      data: {
        key: { remoteJid: `${TELEFONE}@s.whatsapp.net`, fromMe: false, id: 'REACAO-1' },
        message: { reactionMessage: { text: '👍', key: { id: 'LEAD-1' } } },
        messageType: 'reactionMessage',
      },
    });
    expect(amb.fake.enviosTexto).toEqual([]);
  });

  it('falha da Evolution: fica falhou, sem nova tentativa; "Tentar de novo" envia', async () => {
    const { contaId, admin, webhook } = await cenario();
    amb.fake.falharEnvio = true;
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'oi', { pushName: '' }));
    const resposta = (await mensagensDaConta(contaId)).find((m) => m.origem === 'fora_horario')!;
    expect(resposta.status).toBe('falhou');
    expect(resposta.texto).toMatch(/^Olá, tudo bem! /);

    // Outra mensagem do lead no mesmo período não tenta de novo.
    amb.fake.falharEnvio = false;
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'oi?'));
    expect(amb.fake.enviosTexto).toEqual([]);

    const re = await amb.api(admin).post(`/api/mensagens/${resposta.id}/reenviar`);
    expect(re.status).toBe(200);
    expect(re.body).toMatchObject({ id: resposta.id, status: 'enviada', origem: 'fora_horario' });
    expect(amb.fake.enviosTexto).toHaveLength(1);
  });

  describe('reenvio fora do período em que foi registrada', () => {
    async function respostaQueFalhou() {
      const c = await cenario();
      amb.fake.falharEnvio = true;
      await amb.webhook(c.webhook, mensagemTexto(TELEFONE, 'oi'));
      amb.fake.falharEnvio = false;
      const resposta = (await mensagensDaConta(c.contaId)).find((m) => m.origem === 'fora_horario')!;
      expect(resposta.status).toBe('falhou');
      return { ...c, resposta };
    }

    async function reenvioExpirado(admin: Usuario, mensagemId: string) {
      const re = await amb.api(admin).post(`/api/mensagens/${mensagemId}/reenviar`);
      expect(re.status).toBe(409);
      expect(re.body).toEqual({
        erro: { codigo: 'resposta_fora_horario_expirada', mensagem: 'O atendimento já abriu. Responda pelo chat.' },
      });
      expect(amb.fake.enviosTexto).toEqual([]);
      const { data } = await amb.admin.from('mensagens').select('status').eq('id', mensagemId).single();
      expect(data!.status).toBe('falhou');
    }

    it('a empresa abriu: 409 resposta_fora_horario_expirada', async () => {
      const { admin, resposta } = await respostaQueFalhou();
      await horario(admin, [{ diaSemana: hojeBrasilia(), inicio: '00:00', fim: '24:00' }]);
      await reenvioExpirado(admin, resposta.id);
    });

    it('fechada, mas em outro período: 409 resposta_fora_horario_expirada', async () => {
      const { admin, resposta } = await respostaQueFalhou();
      // Simula a resposta de um período fechado anterior (uma semana antes do atual).
      const { data: envio } = await amb.admin
        .from('respostas_fora_horario_envios')
        .select('periodo_inicio')
        .eq('mensagem_id', resposta.id)
        .single();
      const anterior = new Date(new Date(envio!.periodo_inicio).getTime() - 7 * 86_400_000).toISOString();
      const { error } = await amb.admin
        .from('respostas_fora_horario_envios')
        .update({ periodo_inicio: anterior })
        .eq('mensagem_id', resposta.id);
      expect(error).toBeNull();
      await reenvioExpirado(admin, resposta.id);
    });
  });

  describe('rotas da configuração', () => {
    it('GET devolve o padrão desligado; PUT salva e valida', async () => {
      const { admin } = await amb.criarConta();
      const g = await amb.api(admin).get('/api/resposta-fora-horario');
      expect(g.status).toBe(200);
      expect(g.body).toEqual({ ativo: false, mensagem: MENSAGEM_FORA_HORARIO_PADRAO, atualizadoEm: null });

      const p = await amb.api(admin).put('/api/resposta-fora-horario').send({ ativo: true, mensagem: '  Voltamos {proxima_abertura}.  ' });
      expect(p.status).toBe(200);
      expect(p.body).toMatchObject({ ativo: true, mensagem: 'Voltamos {proxima_abertura}.' });
      expect(p.body.atualizadoEm).toBeTruthy();
      const g2 = await amb.api(admin).get('/api/resposta-fora-horario');
      expect(g2.body).toMatchObject({ ativo: true, mensagem: 'Voltamos {proxima_abertura}.' });

      expect((await amb.api(admin).put('/api/resposta-fora-horario').send({ ativo: true, mensagem: '   ' })).status).toBe(422);
      expect((await amb.api(admin).put('/api/resposta-fora-horario').send({ ativo: true, mensagem: 'x'.repeat(1001) })).status).toBe(
        422,
      );
      expect((await amb.api(admin).put('/api/resposta-fora-horario').send({ mensagem: 'oi' })).status).toBe(422);
      expect((await amb.api(admin).put('/api/resposta-fora-horario').send({ ativo: true, mensagem: 'x'.repeat(1000) })).status).toBe(
        200,
      );
    });

    it('permissões: editar exige automacoes.editar; ler, automacoes.ver; cada conta só a sua', async () => {
      const a = await amb.criarConta();
      const b = await amb.criarConta();
      await ligar(a.admin, 'Mensagem da conta A');

      const supervisor = await amb.criarMembro(a.contaId, 'Supervisor');
      const atendente = await amb.criarMembro(a.contaId, 'Atendente');
      const editor = await amb.criarMembro(a.contaId, await amb.criarCargo(a.contaId, 'Editor', ['automacoes.ver', 'automacoes.editar']));

      expect((await amb.api(supervisor).get('/api/resposta-fora-horario')).body).toMatchObject({ mensagem: 'Mensagem da conta A' });
      expect((await amb.api(supervisor).put('/api/resposta-fora-horario').send({ ativo: false, mensagem: 'x' })).status).toBe(403);
      expect((await amb.api(atendente).get('/api/resposta-fora-horario')).status).toBe(403);
      expect((await amb.api(editor).put('/api/resposta-fora-horario').send({ ativo: false, mensagem: 'Do editor' })).status).toBe(200);

      // Conta B não vê nem altera a da conta A.
      expect((await amb.api(b.admin).get('/api/resposta-fora-horario')).body).toMatchObject({ ativo: false, atualizadoEm: null });
      const { data } = await amb.admin.from('respostas_fora_horario').select('mensagem').eq('conta_id', a.contaId).single();
      expect(data!.mensagem).toBe('Do editor');

      // Leitura direta pelo front (RLS): supervisor lê, atendente não.
      expect((await amb.clienteDe(supervisor).from('respostas_fora_horario').select('mensagem')).data).toEqual([{ mensagem: 'Do editor' }]);
      expect((await amb.clienteDe(atendente).from('respostas_fora_horario').select('mensagem')).data).toEqual([]);
      expect((await amb.clienteDe(b.admin).from('respostas_fora_horario').select('mensagem')).data).toEqual([]);
    });
  });
});
