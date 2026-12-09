import { randomBytes, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITE_FIGURINHA_BYTES } from '../src/figurinha.js';
import { Ambiente, mensagemTexto } from './ambiente.js';

const NUMERO = '5511987654321';
const jid = `${NUMERO}@s.whatsapp.net`;

const upsert = (message: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  event: 'messages.upsert',
  data: {
    key: { remoteJid: jid, fromMe: false, id: `MSG-${randomUUID()}` },
    pushName: 'Cliente Teste',
    message,
    messageTimestamp: Math.floor(Date.now() / 1000),
    ...extra,
  },
});

/** WebP de verdade (o hash e a leitura do cabeçalho precisam de bytes válidos). */
async function webp(cor = '#ff0000'): Promise<Buffer> {
  return sharp({ create: { width: 64, height: 64, channels: 4, background: cor } }).webp().toBuffer();
}

describe('tipos de mensagem novos', () => {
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
    return { ...base, webhook, conexao };
  }

  async function conversaDe(contaId: string) {
    const { data } = await amb.admin.from('conversas').select('*').eq('conta_id', contaId).single();
    return data!;
  }

  async function previa(conversaId: string) {
    const { data } = await amb.admin.from('conversa_previas').select('previa').eq('conversa_id', conversaId).single();
    return data?.previa;
  }

  it('recebe figurinha, localização, contato, enquete e visualização única como mensagem nova normal', async () => {
    const { contaId, webhook } = await cenario();
    amb.fake.midiaBaixada = { base64: (await webp()).toString('base64'), mime: 'image/webp' };

    await amb.webhook(webhook, upsert({ stickerMessage: { mimetype: 'image/webp', isAnimated: false } }));
    const conversa = await conversaDe(contaId);
    expect(await previa(conversa.id)).toBe('🏷️ Figurinha');
    await amb.webhook(
      webhook,
      upsert({ locationMessage: { degreesLatitude: -23.5, degreesLongitude: -46.6, name: 'Loja', address: 'Rua A, 1' } }),
    );
    expect(await previa(conversa.id)).toBe('📍 Localização');
    await amb.webhook(
      webhook,
      upsert({ contactMessage: { displayName: 'João', vcard: 'BEGIN:VCARD\nFN:João Exemplo\nTEL;waid=5511912345678:+55 11 91234-5678\nEND:VCARD' } }),
    );
    expect(await previa(conversa.id)).toBe('👤 Contato: João Exemplo');
    await amb.webhook(webhook, upsert({ pollCreationMessageV3: { name: 'Qual cor?', options: [{ optionName: 'Azul' }], selectableOptionsCount: 1 } }));
    expect(await previa(conversa.id)).toBe('📊 Enquete: Qual cor?');
    await amb.webhook(webhook, upsert({ viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', viewOnce: true } } } }));
    expect(await previa(conversa.id)).toBe('📷 Visualização única');

    const { data: msgs } = await amb.admin
      .from('mensagens')
      .select('tipo, texto, dados, midia_path, midia_mime')
      .eq('conversa_id', conversa.id)
      .order('criado_em');
    expect(msgs!.map((m) => m.tipo)).toEqual(['figurinha', 'localizacao', 'contato', 'enquete', 'visualizacao_unica']);
    expect(msgs![0]).toMatchObject({ midia_mime: 'image/webp', dados: { animada: false, hash: expect.stringMatching(/^[0-9a-f]{64}$/) } });
    expect(msgs![0]!.midia_path).toMatch(/\.webp$/);
    expect(msgs![1]!.dados).toMatchObject({ latitude: -23.5, longitude: -46.6, nome: 'Loja', ao_vivo: false });
    expect(msgs![2]).toMatchObject({ texto: 'João Exemplo', dados: { contatos: [{ telefones: [{ numero: '5511912345678' }] }] } });
    expect(msgs![3]!.dados).toEqual({ pergunta: 'Qual cor?', opcoes: ['Azul'], multipla: false });
    expect(msgs![4]).toMatchObject({ midia_path: null, dados: { midia: 'imagem' } });
    // Só a figurinha foi baixada; a visualização única não.
    expect(amb.fake.midiasBaixadas).toHaveLength(1);

    // Mensagem nova normal: não lida e evento de automação para cada uma.
    expect((await conversaDe(contaId)).nao_lidas).toBe(5);
    const { count } = await amb.admin
      .from('automacao_eventos')
      .select('id', { count: 'exact', head: true })
      .eq('conta_id', contaId)
      .eq('tipo', 'mensagem_recebida');
    expect(count).toBe(5);
  });

  it('figurinha de lead em ganho reentra no funil como texto', async () => {
    const { admin, contaId, funil, webhook } = await cenario();
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    const { data: lead } = await amb.admin.from('leads').select('id').eq('conta_id', contaId).single();
    const ganho = funil.etapas.find((e) => e.tipo === 'ganho')!;
    await amb.api(admin).post(`/api/leads/${lead!.id}/mover`).send({ etapaId: ganho.id });
    await amb.webhook(webhook, upsert({ stickerMessage: { mimetype: 'image/webp' } }));
    const { data: depois } = await amb.admin.from('leads').select('etapa_id').eq('id', lead!.id).single();
    expect(depois!.etapa_id).toBe(funil.etapas[0]!.id);
  });

  it('localização em tempo real: a repetição com o mesmo id atualiza a posição', async () => {
    const { contaId, webhook } = await cenario();
    const id = 'LIVE-1';
    const live = (lat: number) => ({
      event: 'messages.upsert',
      data: { key: { remoteJid: jid, fromMe: false, id }, message: { liveLocationMessage: { degreesLatitude: lat, degreesLongitude: -46 } } },
    });
    await amb.webhook(webhook, live(-23.1));
    await amb.webhook(webhook, live(-23.2));
    const { data: msgs } = await amb.admin.from('mensagens').select('dados').eq('conta_id', contaId);
    expect(msgs).toHaveLength(1);
    expect(msgs![0]!.dados).toMatchObject({ latitude: -23.2, ao_vivo: true });
    expect((await conversaDe(contaId)).nao_lidas).toBe(1);
  });

  it('chamada perdida: conta não lida, troca a prévia, não mexe no funil nem gera evento; repetida não duplica', async () => {
    const { admin, contaId, funil, webhook } = await cenario();
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi'));
    const { data: lead } = await amb.admin.from('leads').select('id').eq('conta_id', contaId).single();
    const ganho = funil.etapas.find((e) => e.tipo === 'ganho')!;
    await amb.api(admin).post(`/api/leads/${lead!.id}/mover`).send({ etapaId: ganho.id });
    const { count: eventosAntes } = await amb.admin
      .from('automacao_eventos')
      .select('id', { count: 'exact', head: true })
      .eq('conta_id', contaId);

    const chamada = { event: 'call', data: { id: 'CALL-1', from: jid, status: 'timeout', isVideo: true, isGroup: false, date: new Date().toISOString() } };
    expect((await amb.webhook(webhook, chamada)).status).toBe(200);
    await amb.webhook(webhook, chamada);
    // Mesmo toque chegando como registro de chamada (outro id): deduplicado pela janela de 2 minutos.
    await amb.webhook(webhook, { event: 'messages.upsert', data: { key: { remoteJid: jid, fromMe: false, id: 'STUB-1' }, messageStubType: 41 } });

    const conversa = await conversaDe(contaId);
    const { data: chamadas } = await amb.admin.from('mensagens').select('tipo, origem, direcao, dados').eq('tipo', 'chamada').eq('conta_id', contaId);
    expect(chamadas).toEqual([{ tipo: 'chamada', origem: 'lead', direcao: 'entrada', dados: { video: true } }]);
    expect(conversa.nao_lidas).toBe(2);
    expect(await previa(conversa.id)).toBe('📞 Chamada perdida');
    const { data: depois } = await amb.admin.from('leads').select('etapa_id').eq('id', lead!.id).single();
    expect(depois!.etapa_id).toBe(ganho.id);
    const { count: eventosDepois } = await amb.admin
      .from('automacao_eventos')
      .select('id', { count: 'exact', head: true })
      .eq('conta_id', contaId);
    expect(eventosDepois).toBe(eventosAntes);
  });

  it('chamada de número que ainda não é lead é ignorada (não cria lead)', async () => {
    const { contaId, webhook } = await cenario();
    const r = await amb.webhook(webhook, { event: 'call', data: { id: 'CALL-2', from: jid, status: 'timeout' } });
    expect(r.status).toBe(200);
    const { count } = await amb.admin.from('leads').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(count).toBe(0);
  });

  it('apagada pelo cliente: marca apagada_em sem perder o conteúdo, não conta não lida, prévia vira "Mensagem apagada"', async () => {
    const { contaId, webhook } = await cenario();
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'mensagem secreta', { id: 'ORIG-1' }));
    const conversa = await conversaDe(contaId);
    await amb.admin.from('conversas').update({ nao_lidas: 0 }).eq('id', conversa.id);

    const revoke = upsert({ protocolMessage: { key: { id: 'ORIG-1', remoteJid: '5511900000000@s.whatsapp.net', fromMe: true }, type: 'REVOKE' } });
    expect((await amb.webhook(webhook, revoke)).status).toBe(200);
    // Repetição (e o messages.delete da mesma ação) é idempotente.
    await amb.webhook(webhook, { event: 'messages.delete', data: { remoteJid: jid, fromMe: false, id: 'ORIG-1', status: 'DELETED' } });

    const { data: msg } = await amb.admin.from('mensagens').select('texto, apagada_em').eq('externo_id', 'ORIG-1').single();
    expect(msg!.texto).toBe('mensagem secreta');
    expect(msg!.apagada_em).toBeTruthy();
    expect((await conversaDe(contaId)).nao_lidas).toBe(0);
    expect(await previa(conversa.id)).toBe('🚫 Mensagem apagada');
    const { count } = await amb.admin.from('mensagens').select('id', { count: 'exact', head: true }).eq('conversa_id', conversa.id);
    expect(count).toBe(1);
  });

  it('editada pelo cliente: troca o texto, guarda o anterior e marca editada_em', async () => {
    const { contaId, webhook } = await cenario();
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'quero o verde', { id: 'ORIG-2' }));
    const conversa = await conversaDe(contaId);
    await amb.admin.from('conversas').update({ nao_lidas: 0 }).eq('id', conversa.id);

    const edicao = {
      event: 'messages.edited',
      data: { key: { id: 'ORIG-2', remoteJid: '5511900000000@s.whatsapp.net', fromMe: true }, type: 'MESSAGE_EDIT', editedMessage: { conversation: 'quero o azul' } },
    };
    await amb.webhook(webhook, edicao);
    await amb.webhook(webhook, edicao);
    const { data: msg } = await amb.admin.from('mensagens').select('texto, texto_anterior, editada_em').eq('externo_id', 'ORIG-2').single();
    expect(msg).toMatchObject({ texto: 'quero o azul', texto_anterior: 'quero o verde' });
    expect(msg!.editada_em).toBeTruthy();
    expect((await conversaDe(contaId)).nao_lidas).toBe(0);
    expect(await previa(conversa.id)).toBe('quero o azul');
  });

  it('apagar e editar com original fora do CRM (ou de outra conta) só registram em log', async () => {
    const a = await cenario();
    const b = await amb.criarConta();
    const bx = await amb.criarConexao(b.admin, b.funil.id);
    await amb.webhook(bx.webhook, mensagemTexto(NUMERO, 'da conta B', { id: 'ORIG-B' }));

    const r1 = await amb.webhook(a.webhook, { event: 'messages.delete', data: { remoteJid: jid, fromMe: false, id: 'ORIG-B' } });
    const r2 = await amb.webhook(a.webhook, {
      event: 'messages.edited',
      data: { key: { id: 'ORIG-B' }, type: 14, editedMessage: { conversation: 'invadido' } },
    });
    expect([r1.status, r2.status]).toEqual([200, 200]);
    const { data: msg } = await amb.admin.from('mensagens').select('texto, apagada_em, editada_em').eq('externo_id', 'ORIG-B').single();
    expect(msg).toEqual({ texto: 'da conta B', apagada_em: null, editada_em: null });
  });

  describe('envio de figurinha', () => {
    async function comConversa() {
      const base = await cenario();
      await amb.webhook(base.webhook, mensagemTexto(NUMERO, 'oi'));
      return { ...base, conversa: await conversaDe(base.contaId) };
    }

    it('arquivo: converte para WebP 512×512 abaixo de 100 KB e envia por enviarFigurinha', async () => {
      const { admin, contaId, conversa } = await comConversa();
      // PNG grande e com ruído (difícil de comprimir).
      const ruido = randomBytes(1400 * 900 * 3);
      const png = await sharp(ruido, { raw: { width: 1400, height: 900, channels: 3 } }).png().toBuffer();
      const r = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/figurinha`)
        .attach('arquivo', png, { filename: 'foto.png', contentType: 'image/png' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ tipo: 'figurinha', status: 'enviada', assinatura: null, texto: null, midia_mime: 'image/webp' });
      expect(r.body.midia_path).toMatch(new RegExp(`^${contaId}/${conversa.id}/.+\\.webp$`));
      expect(amb.fake.enviosFigurinha).toHaveLength(1);
      const enviada = Buffer.from(amb.fake.enviosFigurinha[0]!.base64, 'base64');
      expect(enviada.length).toBeLessThanOrEqual(LIMITE_FIGURINHA_BYTES);
      expect(await sharp(enviada).metadata()).toMatchObject({ format: 'webp', width: 512, height: 512 });
      const { data: msg } = await amb.admin.from('mensagens').select('dados').eq('id', r.body.id).single();
      expect(msg!.dados).toMatchObject({ animada: false, hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    });

    it('arquivo inválido (GIF) → 422; maior que 5 MB → 413', async () => {
      const { admin, conversa } = await comConversa();
      const gif = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#000' } }).gif().toBuffer();
      const r = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/figurinha`)
        .attach('arquivo', gif, { filename: 'a.gif', contentType: 'image/gif' });
      expect(r.status).toBe(422);
      const grande = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/figurinha`)
        .attach('arquivo', Buffer.alloc(5 * 1024 * 1024 + 10), { filename: 'g.png', contentType: 'image/png' });
      expect(grande.status).toBe(413);
      expect(amb.fake.enviosFigurinha).toHaveLength(0);
    });

    it('recente e favorita: reenvia pelo caminho do bucket; favoritar é idempotente e desfavoritar remove', async () => {
      const { admin, contaId, webhook, conversa } = await comConversa();
      const bytes = await webp('#00ff00');
      amb.fake.midiaBaixada = { base64: bytes.toString('base64'), mime: 'image/webp' };
      await amb.webhook(webhook, upsert({ stickerMessage: { mimetype: 'image/webp' } }));
      const { data: recebida } = await amb.admin
        .from('mensagens')
        .select('id, midia_path')
        .eq('conta_id', contaId)
        .eq('tipo', 'figurinha')
        .single();

      const recente = await amb.api(admin).post(`/api/conversas/${conversa.id}/figurinha`).send({ midiaPath: recebida!.midia_path });
      expect(recente.status).toBe(201);
      expect(recente.body.midia_path).not.toBe(recebida!.midia_path);
      expect(Buffer.from(amb.fake.enviosFigurinha[0]!.base64, 'base64').equals(bytes)).toBe(true);

      const fav = await amb.api(admin).post('/api/figurinhas/favoritas').send({ mensagemId: recebida!.id });
      expect(fav.status).toBe(201);
      expect(fav.body.midia_path).toMatch(new RegExp(`^${contaId}/figurinhas/[0-9a-f]{64}\\.webp$`));
      const denovo = await amb.api(admin).post('/api/figurinhas/favoritas').send({ mensagemId: recente.body.id });
      expect(denovo.body.midia_path).toBe(fav.body.midia_path);
      const { count } = await amb.admin.from('figurinhas_favoritas').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
      expect(count).toBe(1);

      const daFavorita = await amb.api(admin).post(`/api/conversas/${conversa.id}/figurinha`).send({ midiaPath: fav.body.midia_path });
      expect(daFavorita.status).toBe(201);
      expect(amb.fake.enviosFigurinha).toHaveLength(2);

      // A favorita é lida pela equipe pela RLS.
      const { data: lidas } = await amb.clienteDe(admin).from('figurinhas_favoritas').select('midia_path');
      expect(lidas).toEqual([{ midia_path: fav.body.midia_path }]);

      const del = await amb.api(admin).delete('/api/figurinhas/favoritas').send({ midiaPath: fav.body.midia_path });
      expect(del.status).toBe(204);
      const del2 = await amb.api(admin).delete('/api/figurinhas/favoritas').send({ midiaPath: fav.body.midia_path });
      expect(del2.status).toBe(404);
    });

    it('midiaPath de outra conta, inexistente ou de conversa que o membro não vê → 404', async () => {
      const { admin, contaId, conexao, webhook, conversa } = await comConversa();
      const b = await amb.criarConta();
      const bx = await amb.criarConexao(b.admin, b.funil.id);
      amb.fake.midiaBaixada = { base64: (await webp()).toString('base64'), mime: 'image/webp' };
      await amb.webhook(bx.webhook, upsert({ stickerMessage: { mimetype: 'image/webp' } }));
      const { data: deB } = await amb.admin.from('mensagens').select('midia_path').eq('conta_id', b.contaId).eq('tipo', 'figurinha').single();

      const outraConta = await amb.api(admin).post(`/api/conversas/${conversa.id}/figurinha`).send({ midiaPath: deB!.midia_path });
      expect(outraConta.status).toBe(404);
      const inventado = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/figurinha`)
        .send({ midiaPath: `${contaId}/figurinhas/${'a'.repeat(64)}.webp` });
      expect(inventado.status).toBe(404);
      const travessia = await amb.api(admin).post(`/api/conversas/${conversa.id}/figurinha`).send({ midiaPath: `${contaId}/../x.webp` });
      expect(travessia.status).toBe(422);

      // Atendente do número só vê a conversa sem responsável; a figurinha de outra conversa (com outro responsável) não.
      const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      await amb.webhook(webhook, mensagemTexto('5511911112222', 'outro lead'));
      const { data: outra } = await amb.admin.from('conversas').select('id').eq('conta_id', contaId).neq('id', conversa.id).single();
      await amb.webhook(webhook, upsert({ stickerMessage: { mimetype: 'image/webp' } }, { key: { remoteJid: '5511911112222@s.whatsapp.net', fromMe: false, id: 'STK-O' } }));
      await amb.admin.from('conversas').update({ responsavel_id: admin.id }).eq('id', outra!.id);
      const { data: daOutra } = await amb.admin.from('mensagens').select('midia_path').eq('externo_id', 'STK-O').single();
      const semVer = await amb.api(atendente).post(`/api/conversas/${conversa.id}/figurinha`).send({ midiaPath: daOutra!.midia_path });
      expect(semVer.status).toBe(404);
      expect(amb.fake.enviosFigurinha).toHaveLength(0);
    });

    it('sem mensagens.enviar → 403 para enviar e favoritar', async () => {
      const { contaId, conexao, conversa } = await comConversa();
      const cargo = await amb.criarCargo(contaId, 'Leitor', ['mensagens.ver']);
      const leitor = await amb.criarMembro(contaId, cargo, [conexao.id]);
      const r = await amb.api(leitor).post(`/api/conversas/${conversa.id}/figurinha`).send({ midiaPath: `${contaId}/figurinhas/${'a'.repeat(64)}.webp` });
      expect(r.status).toBe(403);
      const f = await amb.api(leitor).post('/api/figurinhas/favoritas').send({ mensagemId: randomUUID() });
      expect(f.status).toBe(403);
    });
  });
});
