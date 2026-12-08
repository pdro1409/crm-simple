import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Supabase } from '../src/db/cliente.js';
import type { Logger } from '../src/log.js';
import { Ambiente, mensagemTexto } from './ambiente.js';

function logGravado() {
  const linhas: { nivel: string; msg: string; extra?: Record<string, unknown> }[] = [];
  const log: Logger = {
    info: (msg, extra) => linhas.push({ nivel: 'info', msg, extra }),
    warn: (msg, extra) => linhas.push({ nivel: 'warn', msg, extra }),
    error: (msg, extra) => linhas.push({ nivel: 'error', msg, extra }),
  };
  return { log, linhas };
}

const audio = (id: string, numero = '5511987654321') => ({
  event: 'messages.upsert',
  data: {
    key: { remoteJid: `${numero}@s.whatsapp.net`, fromMe: false, id },
    message: { audioMessage: { mimetype: 'audio/ogg; codecs=opus' } },
    messageType: 'audioMessage',
  },
});

describe('webhook da Evolution → banco', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  it('número novo cria o lead na primeira etapa do funil de entrada da conexão', async () => {
    const { admin, contaId } = await amb.criarConta();
    // Funil de entrada diferente do padrão, para provar que vale o da conexão.
    const novo = await amb.api(admin).post('/api/funis').send({ nome: 'Vendas' });
    expect(novo.status).toBe(201);
    const primeira = novo.body.etapas[0];
    const { webhook, conexao } = await amb.criarConexao(admin, novo.body.id);
    expect(conexao.token_final4).toBe('1234');

    const r = await amb.webhook(webhook, mensagemTexto('5511987654321', 'Quero um orçamento', { pushName: 'Maria' }));
    expect(r.status).toBe(200);

    const { data: lead } = await amb.admin.from('leads').select('*').eq('conta_id', contaId).single();
    expect(lead).toMatchObject({ telefone: '5511987654321', nome: 'Maria', funil_id: novo.body.id, etapa_id: primeira.id });
    const { data: movs } = await amb.admin.from('lead_movimentos').select('motivo').eq('lead_id', lead!.id);
    expect(movs).toEqual([{ motivo: 'entrada' }]);
    const { data: conversa } = await amb.admin.from('conversas').select('*').eq('lead_id', lead!.id).single();
    expect(conversa).toMatchObject({ conexao_id: conexao.id, nao_lidas: 1, responsavel_id: null });
    const { data: msgs } = await amb.admin.from('mensagens').select('*').eq('conversa_id', conversa!.id);
    expect(msgs).toHaveLength(1);
    expect(msgs![0]).toMatchObject({ direcao: 'entrada', origem: 'lead', tipo: 'texto', texto: 'Quero um orçamento', status: 'recebida' });
  });

  it('lead em ganho que manda mensagem volta para a etapa de entrada', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook, mensagemTexto('5511912345678', 'primeira'));
    const { data: lead } = await amb.admin.from('leads').select('id').eq('conta_id', contaId).single();

    const ganho = funil.etapas.find((e) => e.tipo === 'ganho')!;
    const mov = await amb.api(admin).post(`/api/leads/${lead!.id}/mover`).send({ etapaId: ganho.id });
    expect(mov.status).toBe(200);
    expect(mov.body.etapa_id).toBe(ganho.id);

    await amb.webhook(webhook, mensagemTexto('5511912345678', 'voltei'));
    const { data: depois } = await amb.admin.from('leads').select('etapa_id').eq('id', lead!.id).single();
    expect(depois!.etapa_id).toBe(funil.etapas[0]!.id);
    const { data: movs } = await amb.admin
      .from('lead_movimentos')
      .select('motivo')
      .eq('lead_id', lead!.id)
      .order('criado_em');
    expect(movs!.map((m) => m.motivo)).toEqual(['entrada', 'manual', 'reentrada_automatica']);
  });

  it('token inválido → 401 e nada é gravado', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { conexao } = await amb.criarConexao(admin, funil.id);
    const r = await amb.webhook(`/webhooks/evolution/${conexao.id}?token=${'0'.repeat(64)}`, mensagemTexto('5511987654321', 'oi'));
    expect(r.status).toBe(401);
    const semToken = await amb.webhook(`/webhooks/evolution/${conexao.id}`, mensagemTexto('5511987654321', 'oi'));
    expect(semToken.status).toBe(401);
    const { count } = await amb.admin.from('leads').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(count).toBe(0);
  });

  it('mensagem de grupo é ignorada com 200', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    const corpo = {
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '120363025246125486@g.us', fromMe: false, id: 'GRP1', participant: '5511987654321@s.whatsapp.net' },
        message: { conversation: 'no grupo' },
        messageType: 'conversation',
      },
    };
    const r = await amb.webhook(webhook, corpo);
    expect(r.status).toBe(200);
    const { count } = await amb.admin.from('leads').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(count).toBe(0);
  });

  it('repetição do webhook não duplica; mídia vai para o storage; status e conexão atualizam', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(admin, funil.id);
    const corpo = mensagemTexto('5511987654321', 'oi', { id: 'REPETIDA' });
    await amb.webhook(webhook, corpo);
    await amb.webhook(webhook, corpo);
    const { count } = await amb.admin.from('mensagens').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(count).toBe(1);

    // Mesmo com base64 no payload, a mídia é sempre baixada pelo provedor.
    await amb.webhook(webhook, {
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '5511987654321@s.whatsapp.net', fromMe: false, id: 'IMG1' },
        message: { imageMessage: { mimetype: 'image/png', caption: 'foto' }, base64: Buffer.from('png-falso').toString('base64') },
        messageType: 'imageMessage',
      },
    });
    await amb.webhook(webhook, audio('AUD1'));
    expect(amb.fake.midiasBaixadas).toEqual(['IMG1', 'AUD1']);
    const { data: midias } = await amb.admin
      .from('mensagens')
      .select('externo_id, tipo, texto, midia_path, midia_mime, conversa_id')
      .eq('conta_id', contaId)
      .in('externo_id', ['IMG1', 'AUD1'])
      .order('externo_id');
    expect(midias).toHaveLength(2);
    for (const m of midias!) {
      expect(m.midia_path).toMatch(new RegExp(`^${contaId}/${m.conversa_id}/[0-9a-f-]{36}\\.(png|ogg)$`));
      const { data: arquivo } = await amb.admin.storage.from('midias').download(m.midia_path!);
      expect(arquivo).not.toBeNull();
    }
    expect(midias![0]).toMatchObject({ externo_id: 'AUD1', tipo: 'audio', midia_mime: 'audio/ogg' });
    expect(midias![1]).toMatchObject({ externo_id: 'IMG1', tipo: 'imagem', texto: 'foto', midia_mime: 'image/png' });

    await amb.webhook(webhook, { event: 'connection.update', data: { state: 'open', wuid: '5511900000000@s.whatsapp.net' } });
    const { data: c } = await amb.admin.from('conexoes').select('status, numero').eq('id', conexao.id).single();
    expect(c).toEqual({ status: 'conectado', numero: '5511900000000' });
  });
  it('token pelo header x-webhook-token (sem query) também vale', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { caminho, token } = await amb.criarConexao(admin, funil.id);
    const r = await amb.webhook(caminho, mensagemTexto('5511987654321', 'via header'), { 'x-webhook-token': token });
    expect(r.status).toBe(200);
    const { count } = await amb.admin.from('mensagens').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(count).toBe(1);
    const errado = await amb.webhook(caminho, mensagemTexto('5511987654321', 'x'), { 'x-webhook-token': 'f'.repeat(64) });
    expect(errado.status).toBe(401);
  });

  it('token é conferido antes de ler o corpo: JSON inválido ou corpo grande com token errado → 401', async () => {
    const { admin, funil } = await amb.criarConta();
    const { conexao, caminho, token } = await amb.criarConexao(admin, funil.id);
    const errado = `/webhooks/evolution/${conexao.id}?token=${'0'.repeat(64)}`;
    const quebrado = await request(amb.app).post(errado).set('content-type', 'application/json').send('{nao é json');
    expect(quebrado.status).toBe(401);
    const uuidInvalido = await request(amb.app).post('/webhooks/evolution/nao-uuid?token=x').set('content-type', 'application/json').send('{');
    expect(uuidInvalido.status).toBe(401);

    // Com token certo, o corpo passa pelo limite de 25 MB.
    const grande = JSON.stringify({ event: 'x', data: 'a'.repeat(26 * 1024 * 1024) });
    const r = await request(amb.app)
      .post(caminho)
      .set('x-webhook-token', token)
      .set('content-type', 'application/json')
      .send(grande);
    expect(r.status).toBe(413);
  });

  it('webhook é síncrono: a mensagem já está gravada quando a resposta chega; a mídia fica em segundo plano', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    const r = await request(amb.app).post(webhook).send(audio('AUD-SYNC'));
    expect(r.status).toBe(200);
    const { data: antes } = await amb.admin.from('mensagens').select('tipo, midia_path').eq('conta_id', contaId).single();
    expect(antes).toEqual({ tipo: 'audio', midia_path: null });
    await amb.aguardarTarefas();
    const { data: depois } = await amb.admin.from('mensagens').select('midia_path, midia_mime').eq('conta_id', contaId).single();
    expect(depois!.midia_path).toMatch(/\.ogg$/);
    expect(depois!.midia_mime).toBe('audio/ogg');
  });

  it('erro do banco ao registrar → 500 (a Evolution tenta de novo) e o log traz code e message do Postgres', async () => {
    const { log, linhas } = logGravado();
    const base = new Ambiente();
    const { admin, funil } = await base.criarConta();
    const { webhook } = await base.criarConexao(admin, funil.id);
    // App com um supabase que falha só no RPC de registro.
    const quebrado = new Proxy(base.admin, {
      get(alvo, prop, receptor) {
        if (prop === 'rpc') {
          return (fn: string, args: unknown) =>
            fn === 'registrar_mensagem_recebida'
              ? Promise.resolve({ data: null, error: { code: 'XX000', message: 'falha simulada', details: 'segredo-nao-logar' } })
              : alvo.rpc(fn as never, args as never);
        }
        return Reflect.get(alvo, prop, receptor);
      },
    }) as Supabase;
    const outro = new Ambiente({ supabase: quebrado, log });
    try {
      const r = await outro.webhook(webhook, mensagemTexto('5511987654321', 'oi'));
      expect(r.status).toBe(500);
      const erro = linhas.find((l) => l.nivel === 'error');
      expect(erro?.extra).toMatchObject({ evento: 'mensagem', pg: { code: 'XX000', message: 'falha simulada' } });
      expect(JSON.stringify(linhas)).not.toContain('segredo-nao-logar');
      expect(JSON.stringify(linhas)).not.toContain('token');
    } finally {
      await base.limpar();
    }
  });

  it('webhook repetido de mídia sem midia_path tenta a mídia de novo; com midia_path, não', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    amb.fake.falharBaixarMidia = true;
    expect((await amb.webhook(webhook, audio('AUD-RETRY'))).status).toBe(200);
    const { data: semMidia } = await amb.admin.from('mensagens').select('midia_path').eq('conta_id', contaId).single();
    expect(semMidia!.midia_path).toBeNull();

    amb.fake.falharBaixarMidia = false;
    await amb.webhook(webhook, audio('AUD-RETRY'));
    const { data: comMidia } = await amb.admin.from('mensagens').select('midia_path').eq('conta_id', contaId).single();
    expect(comMidia!.midia_path).toMatch(/\.ogg$/);

    await amb.webhook(webhook, audio('AUD-RETRY'));
    expect(amb.fake.midiasBaixadas).toEqual(['AUD-RETRY', 'AUD-RETRY']);
    const { count } = await amb.admin.from('mensagens').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(count).toBe(1);
  });

  it('mensagem apagada antes de anexar a mídia: o arquivo enviado é removido', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    const original = amb.fake.baixarMidia.bind(amb.fake);
    amb.fake.baixarMidia = async (id: string) => {
      await amb.admin.from('mensagens').delete().eq('externo_id', id).eq('conta_id', contaId);
      return original(id);
    };
    await amb.webhook(webhook, audio('AUD-SUMIU'));
    const { data: conversa } = await amb.admin.from('conversas').select('id').eq('conta_id', contaId).single();
    const { data: arquivos } = await amb.admin.storage.from('midias').list(`${contaId}/${conversa!.id}`);
    expect(arquivos).toEqual([]);
  });

  it('mime fora da lista vira application/octet-stream (.bin); o nome original só vai para midia_nome', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    amb.fake.midiaBaixada = { base64: Buffer.from('<svg/>').toString('base64'), mime: 'image/svg+xml' };
    await amb.webhook(webhook, {
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '5511987654321@s.whatsapp.net', fromMe: false, id: 'DOC-SVG' },
        message: { documentMessage: { mimetype: 'image/svg+xml', fileName: 'desenho.svg' } },
        messageType: 'documentMessage',
      },
    });
    const { data: m } = await amb.admin.from('mensagens').select('midia_path, midia_mime, midia_nome').eq('conta_id', contaId).single();
    expect(m!.midia_path).toMatch(/\.bin$/);
    expect(m).toMatchObject({ midia_mime: 'application/octet-stream', midia_nome: 'desenho.svg' });
  });

  it('reação é ignorada: não grava e não reabre lead em etapa final', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { webhook } = await amb.criarConexao(admin, funil.id);
    await amb.webhook(webhook, mensagemTexto('5511912345678', 'primeira'));
    const { data: lead } = await amb.admin.from('leads').select('id').eq('conta_id', contaId).single();
    const ganho = funil.etapas.find((e) => e.tipo === 'ganho')!;
    await amb.api(admin).post(`/api/leads/${lead!.id}/mover`).send({ etapaId: ganho.id });

    const r = await amb.webhook(webhook, {
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '5511912345678@s.whatsapp.net', fromMe: false, id: 'REACAO1' },
        message: { reactionMessage: { text: '👍', key: { id: 'outra' } } },
        messageType: 'reactionMessage',
      },
    });
    expect(r.status).toBe(200);
    const { data: depois } = await amb.admin.from('leads').select('etapa_id').eq('id', lead!.id).single();
    expect(depois!.etapa_id).toBe(ganho.id);
    const { count } = await amb.admin.from('mensagens').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(count).toBe(1);
  });

  it('@lid sem número alternativo: ignorado com warn (conexaoId e motivo)', async () => {
    const { log, linhas } = logGravado();
    const outro = new Ambiente({ log });
    try {
      const { admin, funil } = await outro.criarConta();
      const { webhook, conexao } = await outro.criarConexao(admin, funil.id);
      const r = await outro.webhook(webhook, {
        event: 'messages.upsert',
        data: { key: { remoteJid: '123456789@lid', fromMe: false, id: 'LID1' }, message: { conversation: 'oi' } },
      });
      expect(r.status).toBe(200);
      expect(linhas).toContainEqual({
        nivel: 'warn',
        msg: 'mensagem do webhook ignorada',
        extra: { conexaoId: conexao.id, motivo: expect.stringContaining('telefone não identificado') },
      });
    } finally {
      await outro.limpar();
    }
  });

  it('rate limit do webhook por IP → 429', async () => {
    const outro = new Ambiente({ limites: { webhookPorMinuto: 2 } });
    try {
      const { admin, funil } = await outro.criarConta();
      const { webhook } = await outro.criarConexao(admin, funil.id);
      const corpo = { event: 'chats.upsert', data: {} };
      expect((await outro.webhook(webhook, corpo)).status).toBe(200);
      expect((await outro.webhook(webhook, corpo)).status).toBe(200);
      const r = await outro.webhook(webhook, corpo);
      expect(r.status).toBe(429);
      expect(r.body.erro.codigo).toBe('muitas_requisicoes');
    } finally {
      await outro.limpar();
    }
  });
});
