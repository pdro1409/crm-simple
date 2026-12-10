import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { interpretarWebhook } from './webhook-evolution.js';

const fixture = (nome: string): unknown =>
  JSON.parse(readFileSync(new URL(`./__fixtures__/${nome}.json`, import.meta.url), 'utf8'));

describe('interpretarWebhook', () => {
  it('texto simples (conversation)', () => {
    expect(interpretarWebhook(fixture('upsert-texto'))).toEqual([
      {
        tipo: 'mensagem',
        mensagem: {
          externoId: '3EB0A1B2C3D4',
          fromMe: false,
          telefone: '5511987654321',
          nome: 'Maria Cliente',
          criadoEm: new Date(1765195200 * 1000),
          tipo: 'texto',
          texto: 'Oi, tudo bem?',
          midia: null,
          citacao: null,
          dados: null,
        },
      },
    ]);
  });

  it('evento em maiúsculas, data em array, extendedTextMessage, fromMe e celular sem nono dígito', () => {
    const [ev] = interpretarWebhook(fixture('upsert-extended-sem-nono'));
    expect(ev).toMatchObject({
      tipo: 'mensagem',
      mensagem: { fromMe: true, telefone: '5511987654321', nome: null, texto: 'Respondendo do celular', tipo: 'texto' },
    });
  });

  it('resposta com citação: lê contextInfo.stanzaId e a prévia do quotedMessage', () => {
    const base = (message: unknown, extra: Record<string, unknown> = {}) => ({
      event: 'messages.upsert',
      data: { key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'R1' }, message, ...extra },
    });
    const ctx = (quotedMessage: unknown) => ({ stanzaId: 'ORIG', participant: '5511987654321@s.whatsapp.net', quotedMessage });
    const citacao = (corpo: unknown) => {
      const [ev] = interpretarWebhook(corpo);
      return ev?.tipo === 'mensagem' ? ev.mensagem.citacao : undefined;
    };

    expect(citacao(base({ extendedTextMessage: { text: 'sim', contextInfo: ctx({ conversation: 'Tem azul?' }) } }))).toEqual({
      externoId: 'ORIG',
      previa: 'Tem azul?',
    });
    // Legenda de imagem respondendo a uma foto sem legenda.
    expect(
      citacao(base({ imageMessage: { caption: 'esta', mimetype: 'image/jpeg', contextInfo: ctx({ imageMessage: {} }) } })),
    ).toEqual({ externoId: 'ORIG', previa: '📷 Foto' });
    expect(citacao(base({ extendedTextMessage: { text: 'ok', contextInfo: ctx({ audioMessage: { seconds: 12 } }) } }))).toEqual({
      externoId: 'ORIG',
      previa: '🎤 Áudio (0:12)',
    });
    expect(
      citacao(base({ conversation: 'x' }, { contextInfo: ctx({ documentMessage: { fileName: 'proposta.pdf' } }) })),
    ).toEqual({ externoId: 'ORIG', previa: '📄 proposta.pdf' });
    // Prévia cortada em 140; sem quotedMessage, prévia nula.
    expect(
      citacao(base({ extendedTextMessage: { text: 'a', contextInfo: ctx({ conversation: 'x'.repeat(300) }) } }))?.previa,
    ).toHaveLength(140);
    expect(citacao(base({ extendedTextMessage: { text: 'a', contextInfo: { stanzaId: 'ORIG' } } }))).toEqual({
      externoId: 'ORIG',
      previa: null,
    });
    // Encaminhada/sem stanzaId: sem citação.
    expect(citacao(base({ extendedTextMessage: { text: 'a', contextInfo: { isForwarded: true } } }))).toBeNull();
  });

  it('@lid usa remoteJidAlt; sem número alternativo é ignorado', () => {
    expect(interpretarWebhook(fixture('upsert-lid'))[0]).toMatchObject({ mensagem: { telefone: '5521998765432' } });
    expect(interpretarWebhook(fixture('upsert-lid-sem-numero'))[0]).toMatchObject({ tipo: 'ignorado', alertar: true });
  });

  it('@lid usa senderPn quando não há remoteJidAlt', () => {
    const corpo = {
      event: 'messages.upsert',
      data: { key: { remoteJid: '1@lid', senderPn: '5531991234567@s.whatsapp.net', id: 'X' }, message: { conversation: 'a' } },
    };
    expect(interpretarWebhook(corpo)[0]).toMatchObject({ mensagem: { telefone: '5531991234567' } });
  });

  it('ignora grupo e status@broadcast', () => {
    expect(interpretarWebhook(fixture('upsert-grupo'))[0]?.tipo).toBe('ignorado');
    expect(interpretarWebhook(fixture('upsert-status-broadcast'))[0]?.tipo).toBe('ignorado');
  });

  it('imagem com legenda: base64 do payload é ignorado (a mídia é sempre baixada)', () => {
    const [ev] = interpretarWebhook(fixture('upsert-imagem-base64'));
    expect(ev).toMatchObject({
      mensagem: { tipo: 'imagem', texto: 'Foto do produto', midia: { mime: 'image/jpeg', nomeArquivo: null } },
    });
    expect(ev).not.toHaveProperty('mensagem.midia.base64');
  });

  it('áudio deixa a mídia para baixar depois', () => {
    expect(interpretarWebhook(fixture('upsert-audio-sem-base64'))[0]).toEqual(
      expect.objectContaining({ mensagem: expect.objectContaining({ tipo: 'audio', texto: null, midia: { mime: 'audio/ogg; codecs=opus', nomeArquivo: null } }) }),
    );
  });

  it('documentWithCaptionMessage com base64 em data', () => {
    expect(interpretarWebhook(fixture('upsert-documento-legenda'))[0]).toMatchObject({
      mensagem: {
        tipo: 'documento',
        texto: 'Segue o orçamento',
        midia: { mime: 'application/pdf', nomeArquivo: 'orcamento.pdf' },
      },
    });
  });

  it('localização, contato e vazios sem o mínimo viram nao_suportada com rótulo; o resto, "Mensagem não suportada"', () => {
    const comTipo = (messageType: string) =>
      interpretarWebhook({
        event: 'messages.upsert',
        data: { key: { remoteJid: '5511987654321@s.whatsapp.net', id: `X-${messageType}` }, message: { [messageType]: {} }, messageType },
      })[0];
    expect(comTipo('locationMessage')).toMatchObject({ mensagem: { tipo: 'nao_suportada', texto: 'Localização' } });
    expect(comTipo('liveLocationMessage')).toMatchObject({ mensagem: { texto: 'Localização' } });
    expect(comTipo('contactMessage')).toMatchObject({ mensagem: { tipo: 'nao_suportada', texto: 'Contato' } });
    expect(comTipo('contactsArrayMessage')).toMatchObject({ mensagem: { texto: 'Contato' } });
    expect(comTipo('eventMessage')).toMatchObject({ mensagem: { tipo: 'nao_suportada', texto: 'Mensagem não suportada' } });
  });

  it('reactionMessage vira reação (emoji, alvo e fromMe); text vazio remove; sem alvo é ignorada', () => {
    const corpo = (reactionMessage: unknown, fromMe = false) => ({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '5511987654321@s.whatsapp.net', fromMe, id: 'R1' },
        message: { reactionMessage },
        messageType: 'reactionMessage',
      },
    });
    expect(interpretarWebhook(corpo({ text: '👍', key: { id: 'ALVO', fromMe: true } }))).toEqual([
      { tipo: 'reacao', reacao: { telefone: '5511987654321', fromMe: false, alvoExternoId: 'ALVO', emoji: '👍' } },
    ]);
    expect(interpretarWebhook(corpo({ text: '', key: { id: 'ALVO' } }, true))[0]).toEqual({
      tipo: 'reacao',
      reacao: { telefone: '5511987654321', fromMe: true, alvoExternoId: 'ALVO', emoji: '' },
    });
    expect(interpretarWebhook(corpo({ key: { id: 'ALVO' } }))[0]).toMatchObject({ reacao: { emoji: '' } });
    expect(interpretarWebhook(corpo({ text: '👍' }))[0]).toMatchObject({ tipo: 'ignorado' });
  });

  it.each(['protocolMessage', 'senderKeyDistributionMessage', 'editedMessage', 'pollUpdateMessage'])(
    '%s é ignorado (não grava nem reabre o lead)',
    (messageType) => {
      const corpo = {
        event: 'messages.upsert',
        data: {
          key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'R1' },
          message: { [messageType]: { text: '👍' } },
          messageType,
        },
      };
      if (messageType === 'editedMessage') {
        // Sem protocolMessage dentro: descartado, mas registrado como edição (vai para o log com o motivo).
        expect(interpretarWebhook(corpo)).toEqual([
          {
            tipo: 'ignorado',
            motivo: 'editedMessage sem protocolMessage',
            alteracao: { acao: 'editar', alvoId: null, fromMe: false, rastro: { via: 'messages.upsert', protocoloId: 'R1', jid: 'pn' } },
          },
        ]);
      } else {
        expect(interpretarWebhook(corpo)).toEqual([{ tipo: 'ignorado', motivo: `tipo ${messageType}` }]);
      }
      // Também sem messageType explícito.
      expect(interpretarWebhook({ ...corpo, data: { ...corpo.data, messageType: undefined } })[0]?.tipo).toBe('ignorado');
    },
  );

  it('messages.update mapeia os status e ignora os desconhecidos', () => {
    expect(interpretarWebhook(fixture('update-status'))).toEqual([
      { tipo: 'status', externoId: '3EB0AAA', status: 'entregue' },
      { tipo: 'status', externoId: '3EB0BBB', status: 'lida' },
      { tipo: 'status', externoId: '3EB0CCC', status: 'lida' },
      { tipo: 'status', externoId: '3EB0DDD', status: 'enviada' },
      { tipo: 'status', externoId: '3EB0EEE', status: 'falhou' },
      { tipo: 'ignorado', motivo: 'status PENDING' },
    ]);
  });

  it('connection.update', () => {
    expect(interpretarWebhook(fixture('connection-open'))).toEqual([
      { tipo: 'conexao', estado: 'conectado', numero: '5511900000000' },
    ]);
    expect(interpretarWebhook(fixture('connection-close'))).toEqual([
      { tipo: 'conexao', estado: 'desconectado', numero: null },
    ]);
    expect(interpretarWebhook({ event: 'connection.update', data: { state: 'connecting' } })[0]).toMatchObject({
      estado: 'aguardando_qr',
    });
  });

  it('evento desconhecido ou corpo vazio é ignorado', () => {
    expect(interpretarWebhook({ event: 'chats.upsert', data: {} })[0]?.tipo).toBe('ignorado');
    expect(interpretarWebhook(null)[0]?.tipo).toBe('ignorado');
  });
});
