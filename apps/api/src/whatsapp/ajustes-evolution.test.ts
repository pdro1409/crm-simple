import { describe, expect, it } from 'vitest';
import { estruturaSegura, interpretarWebhook, type EventoWebhook } from './webhook-evolution.js';

const NUMERO = '5511987654321';
const jid = `${NUMERO}@s.whatsapp.net`;

const upsert = (key: Record<string, unknown>, message: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  event: 'messages.upsert',
  data: { key, message, messageTimestamp: 1765195200, ...extra },
});

const revoke = (alvo?: string) => ({ protocolMessage: { key: alvo ? { id: alvo } : {}, type: 'REVOKE' } });
const edicao = (alvo: string, editedMessage: Record<string, unknown>) => ({
  protocolMessage: { key: { id: alvo }, type: 14, editedMessage },
});

const unico = (corpo: unknown): EventoWebhook => {
  const eventos = interpretarWebhook(corpo);
  expect(eventos).toHaveLength(1);
  return eventos[0]!;
};

describe('apagar e editar descartados levam `alteracao` (a API registra no log com o motivo)', () => {
  it('upsert de grupo e de @lid sem número: descartado como apagar, sem telefone no rastro', () => {
    expect(unico(upsert({ remoteJid: '120363025246125486@g.us', id: 'P1', fromMe: false }, revoke('ALVO')))).toEqual({
      tipo: 'ignorado',
      motivo: 'grupo, status ou broadcast',
      alteracao: { acao: 'apagar', alvoId: 'ALVO', fromMe: false, rastro: { via: 'messages.upsert', protocoloId: 'P1', jid: 'grupo' } },
    });
    expect(unico(upsert({ remoteJid: '123456789@lid', id: 'P2', fromMe: false }, edicao('ALVO', { conversation: 'novo' })))).toEqual({
      tipo: 'ignorado',
      motivo: 'telefone não identificado (@lid sem número alternativo)',
      alertar: true,
      alteracao: { acao: 'editar', alvoId: 'ALVO', fromMe: false, rastro: { via: 'messages.upsert', protocoloId: 'P2', jid: 'lid' } },
    });
  });

  it('sem key.id do alvo, edição sem texto e protocolo sem key.id', () => {
    expect(unico(upsert({ remoteJid: jid, id: 'P3', fromMe: false }, revoke()))).toMatchObject({
      tipo: 'ignorado',
      motivo: 'apagar sem key.id da mensagem',
      alteracao: { acao: 'apagar', alvoId: null },
    });
    expect(unico(upsert({ remoteJid: jid, id: 'P4', fromMe: true }, edicao('ALVO', {})))).toMatchObject({
      tipo: 'ignorado',
      motivo: 'edição sem texto',
      alteracao: { acao: 'editar', alvoId: 'ALVO', fromMe: true },
    });
    expect(unico(upsert({ remoteJid: jid, fromMe: false }, revoke('ALVO')))).toMatchObject({
      tipo: 'ignorado',
      motivo: 'mensagem sem key.id',
      alteracao: { acao: 'apagar', alvoId: 'ALVO', rastro: { protocoloId: null } },
    });
  });

  it('messages.delete sem id ou de grupo', () => {
    expect(unico({ event: 'messages.delete', data: { remoteJid: jid, fromMe: false } })).toEqual({
      tipo: 'ignorado',
      motivo: 'messages.delete sem id',
      alteracao: { acao: 'apagar', alvoId: null, fromMe: false, rastro: { via: 'messages.delete', protocoloId: null, jid: 'pn' } },
    });
    expect(unico({ event: 'messages.delete', data: { remoteJid: '1@g.us', id: 'X', fromMe: false } })).toMatchObject({
      motivo: 'grupo, status ou broadcast',
      alteracao: { acao: 'apagar', alvoId: 'X', rastro: { jid: 'grupo' } },
    });
  });

  it('messages.edited com mensagem que não é edição, e protocolo cru de outro tipo', () => {
    expect(unico({ event: 'messages.edited', data: { key: { remoteJid: jid, id: 'E1', fromMe: false }, message: { conversation: 'oi' } } })).toEqual({
      tipo: 'ignorado',
      motivo: 'messages.edited sem edição',
      alteracao: { acao: 'editar', alvoId: null, fromMe: false, rastro: { via: 'messages.edited', protocoloId: 'E1', jid: 'pn' } },
    });
    expect(unico({ event: 'messages.edited', data: { key: { id: 'X' }, type: 'EPHEMERAL_SETTING' } })).toMatchObject({
      tipo: 'ignorado',
      motivo: 'protocolo EPHEMERAL_SETTING',
      alteracao: { acao: 'editar', alvoId: 'X', rastro: { via: 'messages.edited', jid: 'ausente' } },
    });
  });

  it('protocolo cru com type estranho: o motivo leva só um nome seguro', () => {
    const ev = unico({ event: 'messages.edited', data: { key: { id: 'X' }, type: 'x'.repeat(500) + ' 5511987654321' } });
    expect(ev).toMatchObject({ tipo: 'ignorado', motivo: 'protocolo desconhecido' });
    expect(unico({ event: 'messages.edited', data: { key: { id: 'X' }, type: 3 } })).toMatchObject({ motivo: 'protocolo 3' });
  });

  it('messages.update com status DELETED: não aplica, mas fica registrado como apagar', () => {
    expect(unico({ event: 'messages.update', data: { keyId: '3EB0X', remoteJid: jid, fromMe: false, status: 'DELETED' } })).toEqual({
      tipo: 'ignorado',
      motivo: 'messages.update com status DELETED (aplica pelo messages.delete ou pelo upsert)',
      alteracao: { acao: 'apagar', alvoId: '3EB0X', fromMe: false, rastro: { via: 'messages.update', protocoloId: null, jid: 'pn' } },
    });
  });

  it('o rastro nunca carrega telefone nem texto', () => {
    const corpos = [
      upsert({ remoteJid: jid, id: 'P5', fromMe: false }, edicao('ALVO', {})),
      upsert({ remoteJid: jid, id: 'P6', fromMe: false }, edicao('ALVO', { conversation: 'texto secreto' })),
      { event: 'messages.delete', data: { remoteJid: jid, fromMe: false, id: 'ALVO' } },
    ];
    for (const c of corpos) {
      const ev = unico(c);
      const parte = ev.tipo === 'ignorado' ? ev.alteracao : ev.tipo === 'apagada' || ev.tipo === 'editada' ? ev.rastro : null;
      expect(parte).toBeTruthy();
      expect(JSON.stringify(parte)).not.toMatch(/5511987654321|texto secreto/);
    }
  });
});

describe('tipo de mensagem não suportado', () => {
  it('guarda o tipo original em dados.tipo_original e leva só a estrutura do conteúdo para o log', () => {
    const corpo = upsert(
      { remoteJid: jid, id: 'PTV1', fromMe: false },
      {
        ptvMessage: {
          url: 'https://mmg.whatsapp.net/v/arquivo-secreto',
          mimetype: 'video/mp4',
          seconds: 12,
          jpegThumbnail: 'QUJDRA==',
          contextInfo: { mentionedJid: [jid] },
        },
        messageContextInfo: { deviceListMetadata: { senderKeyHash: 'abc' } },
      },
      { messageType: 'ptvMessage', pushName: 'Cliente Teste' },
    );
    const ev = unico(corpo);
    expect(ev).toMatchObject({
      tipo: 'mensagem',
      mensagem: { tipo: 'nao_suportada', texto: 'Mensagem não suportada', dados: { tipo_original: 'ptvMessage' } },
    });
    if (ev.tipo !== 'mensagem') throw new Error('esperava mensagem');
    expect(ev.mensagem.naoSuportada).toEqual({
      tipoOriginal: 'ptvMessage',
      estrutura: {
        ptvMessage: { url: 'string', mimetype: 'string', seconds: 'number', jpegThumbnail: 'string', contextInfo: { mentionedJid: 'array(1)' } },
        messageContextInfo: { deviceListMetadata: { senderKeyHash: 'string' } },
      },
    });
    expect(JSON.stringify(ev.mensagem.naoSuportada)).not.toMatch(/5511987654321|arquivo-secreto|QUJDRA|video\/mp4/);
  });

  it('sem messageType, o tipo é a primeira chave do conteúdo; nome fora do formato vira "desconhecido"', () => {
    const semTipo = unico(upsert({ remoteJid: jid, id: 'EV1', fromMe: false }, { eventMessage: { name: 'Reunião' } }));
    expect(semTipo).toMatchObject({ mensagem: { tipo: 'nao_suportada', dados: { tipo_original: 'eventMessage' } } });

    const estranho = unico(upsert({ remoteJid: jid, id: 'EV2', fromMe: false }, { x: {} }, { messageType: 'tipo com espaço 5511987654321' }));
    expect(estranho).toMatchObject({
      mensagem: { tipo: 'nao_suportada', dados: { tipo_original: 'desconhecido' }, naoSuportada: { tipoOriginal: 'desconhecido' } },
    });
  });

  it('localização sem coordenada válida também grava o tipo original', () => {
    const ev = unico(upsert({ remoteJid: jid, id: 'LOC1', fromMe: false }, { locationMessage: { degreesLatitude: 'x' } }, { messageType: 'locationMessage' }));
    expect(ev).toMatchObject({ mensagem: { tipo: 'nao_suportada', texto: 'Localização', dados: { tipo_original: 'locationMessage' } } });
  });

  it('tipos suportados não levam tipo_original', () => {
    const ev = unico(upsert({ remoteJid: jid, id: 'T1', fromMe: false }, { conversation: 'oi' }, { messageType: 'conversation' }));
    expect(ev).toMatchObject({ mensagem: { tipo: 'texto', dados: null } });
    if (ev.tipo === 'mensagem') expect(ev.mensagem.naoSuportada).toBeUndefined();
  });
});

describe('estruturaSegura', () => {
  it('troca valores pelo tipo, limita profundidade e quantidade de chaves e esconde chave estranha', () => {
    expect(estruturaSegura({ a: 'x', b: 1, c: true, d: null, e: [], f: [{ g: 'y' }, { g: 'z' }] })).toEqual({
      a: 'string',
      b: 'number',
      c: 'boolean',
      d: 'null',
      e: 'array(0)',
      f: [{ g: 'string' }, 2],
    });
    expect(estruturaSegura({ n1: { n2: { n3: { n4: { n5: 'x' } } } } })).toEqual({ n1: { n2: { n3: { n4: 'object' } } } });
    expect(estruturaSegura({ 'chave com espaço': 'x' })).toEqual({ '?': 'string' });
    expect(estruturaSegura({ '5511987654321': 'x' })).toEqual({ '?': 'string' });
    const proto = estruturaSegura(JSON.parse('{"__proto__": {"polluted": "x"}, "a": 1}')) as Record<string, unknown>;
    expect(Object.keys(proto)).toEqual(['__proto__', 'a']);
    expect(JSON.stringify(proto)).toBe('{"__proto__":{"polluted":"string"},"a":"number"}');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const muitas = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`k${i}`, i]));
    const r = estruturaSegura(muitas) as Record<string, unknown>;
    expect(Object.keys(r)).toHaveLength(41);
    expect(r['…']).toBe(5);
  });
});
