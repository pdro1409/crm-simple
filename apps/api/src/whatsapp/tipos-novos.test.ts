import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { interpretarEventoChamada, lerData } from './chamada-evolution.js';
import { lerVcard } from './vcard.js';
import { interpretarWebhook } from './webhook-evolution.js';

const fixture = (nome: string): unknown =>
  JSON.parse(readFileSync(new URL(`./__fixtures__/${nome}.json`, import.meta.url), 'utf8'));

const mensagem = (nome: string) => {
  const [ev] = interpretarWebhook(fixture(nome));
  if (ev?.tipo !== 'mensagem') throw new Error(`esperava mensagem, veio ${JSON.stringify(ev)}`);
  return ev.mensagem;
};

describe('tipos novos da Evolution v2', () => {
  it('figurinha estática e animada: mídia image/webp para baixar e dados.animada', () => {
    expect(mensagem('upsert-sticker')).toMatchObject({
      tipo: 'figurinha',
      texto: null,
      midia: { mime: 'image/webp', nomeArquivo: null },
      dados: { animada: false },
    });
    expect(mensagem('upsert-sticker-animada')).toMatchObject({ tipo: 'figurinha', dados: { animada: true } });
  });

  it('localização fixa: latitude, longitude, nome e endereço; texto = nome', () => {
    expect(mensagem('upsert-localizacao')).toMatchObject({
      tipo: 'localizacao',
      texto: 'Loja Exemplo',
      midia: null,
      dados: { latitude: -23.5613, longitude: -46.6565, nome: 'Loja Exemplo', endereco: 'Av. Exemplo, 1000 - São Paulo', ao_vivo: false },
    });
  });

  it('localização em tempo real: ao_vivo e legenda', () => {
    expect(mensagem('upsert-localizacao-ao-vivo')).toMatchObject({
      tipo: 'localizacao',
      texto: 'Estou chegando',
      dados: { latitude: -22.9068, longitude: -43.1729, ao_vivo: true, legenda: 'Estou chegando', nome: null },
    });
  });

  it('localização com coordenada inválida vira nao_suportada', () => {
    const [ev] = interpretarWebhook({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'L2' },
        message: { locationMessage: { degreesLatitude: 200, degreesLongitude: 0 } },
      },
    });
    expect(ev).toMatchObject({ mensagem: { tipo: 'nao_suportada', texto: 'Localização' } });
  });

  it('contato: vCard com FN e TEL com waid', () => {
    expect(mensagem('upsert-contato')).toMatchObject({
      tipo: 'contato',
      texto: 'João Exemplo',
      dados: {
        contatos: [{ nome: 'João Exemplo', telefones: [{ exibicao: '+55 11 91234-5678', numero: '5511912345678', whatsapp: true }] }],
      },
    });
  });

  it('vários contatos: lista e texto "A e mais N"; telefone sem waid e sem DDI fica sem número', () => {
    const m = mensagem('upsert-contatos');
    expect(m).toMatchObject({ tipo: 'contato', texto: 'Ana Exemplo e mais 1' });
    expect(m.dados).toEqual({
      contatos: [
        { nome: 'Ana Exemplo', telefones: [{ exibicao: '+55 21 98765-0000', numero: '5521987650000', whatsapp: true }] },
        { nome: 'Bruno Fixo', telefones: [{ exibicao: '(11) 3333-4444', numero: null, whatsapp: false }] },
      ],
    });
  });

  it('enquete: pergunta, opções e escolha única', () => {
    expect(mensagem('upsert-enquete')).toMatchObject({
      tipo: 'enquete',
      texto: 'Qual horário prefere?',
      dados: { pergunta: 'Qual horário prefere?', opcoes: ['Manhã', 'Tarde', 'Noite'], multipla: false },
    });
    const [v1] = interpretarWebhook({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'P1' },
        message: { pollCreationMessage: { name: 'Cores?', options: [{ optionName: 'Azul' }], selectableOptionsCount: 0 } },
      },
    });
    expect(v1).toMatchObject({ mensagem: { tipo: 'enquete', dados: { multipla: true, opcoes: ['Azul'] } } });
  });

  it('visualização única: só o aviso, sem baixar nem guardar a legenda', () => {
    expect(mensagem('upsert-visualizacao-unica')).toMatchObject({
      tipo: 'visualizacao_unica',
      texto: null,
      midia: null,
      dados: { midia: 'imagem' },
    });
    const [flag] = interpretarWebhook({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'V2' },
        message: { videoMessage: { mimetype: 'video/mp4', viewOnce: true } },
        messageType: 'videoMessage',
      },
    });
    expect(flag).toMatchObject({ mensagem: { tipo: 'visualizacao_unica', midia: null, dados: { midia: 'video' } } });
    const [audio] = interpretarWebhook({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'V3' },
        message: { viewOnceMessageV2Extension: { message: { audioMessage: { viewOnce: true } } } },
      },
    });
    expect(audio).toMatchObject({ mensagem: { tipo: 'visualizacao_unica', dados: { midia: 'audio' } } });
  });

  it('citação de tipos novos ganha rótulo', () => {
    const [ev] = interpretarWebhook({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'C1' },
        message: {
          extendedTextMessage: {
            text: 'esse',
            contextInfo: { stanzaId: 'ORIG', quotedMessage: { locationMessage: { name: 'Loja Exemplo' } } },
          },
        },
      },
    });
    expect(ev).toMatchObject({ mensagem: { citacao: { externoId: 'ORIG', previa: '📍 Loja Exemplo' } } });
  });

  it('chamada: evento call com timeout vira chamada perdida; outros status são ignorados', () => {
    expect(interpretarWebhook(fixture('call-timeout'))).toEqual([
      {
        tipo: 'chamada',
        chamada: {
          telefone: '5511987654321',
          externoId: 'CALL7F3A2B1C0D',
          video: false,
          criadoEm: new Date('2026-12-09T17:32:10.000Z'),
          origem: 'evento',
        },
      },
    ]);
    const base = { id: 'C2', from: '5511987654321@s.whatsapp.net', isVideo: true, date: 1765195200 };
    expect(interpretarEventoChamada({ ...base, status: 'reject' })).toMatchObject({ tipo: 'chamada', chamada: { video: true } });
    for (const status of ['offer', 'ringing', 'accept', 'terminate']) {
      expect(interpretarEventoChamada({ ...base, status }).tipo).toBe('ignorado');
    }
    expect(interpretarEventoChamada({ ...base, status: 'timeout', isGroup: true }).tipo).toBe('ignorado');
    expect(interpretarEventoChamada({ ...base, status: 'timeout', from: '123@lid' })).toMatchObject({ tipo: 'ignorado', alertar: true });
    expect(interpretarEventoChamada({ ...base, status: 'timeout', from: '123@lid', callerPn: '5511987654321@s.whatsapp.net' })).toMatchObject({
      tipo: 'chamada',
      chamada: { telefone: '5511987654321' },
    });
  });

  it('chamada: messages.upsert com messageStubType de chamada perdida (versões que repassam)', () => {
    const [ev] = interpretarWebhook({
      event: 'messages.upsert',
      data: { key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'STUB1', fromMe: false }, messageStubType: 41, messageTimestamp: 1765195200 },
    });
    expect(ev).toEqual({
      tipo: 'chamada',
      chamada: { telefone: '5511987654321', externoId: 'STUB1', video: true, criadoEm: new Date(1765195200 * 1000), origem: 'registro' },
    });
  });

  it('apagada: upsert com protocolMessage REVOKE usa a key de fora e o id de dentro', () => {
    expect(interpretarWebhook(fixture('upsert-revoke'))).toEqual([
      {
        tipo: 'apagada',
        alvo: { telefone: '5511987654321', fromMe: false, externoId: '3EB0ORIGINAL' },
        rastro: { via: 'messages.upsert', protocoloId: '3EB0REVOKE01', jid: 'pn' },
      },
    ]);
  });

  it('apagada: evento messages.delete', () => {
    expect(interpretarWebhook(fixture('delete'))).toEqual([
      {
        tipo: 'apagada',
        alvo: { telefone: '5511987654321', fromMe: false, externoId: '3EB0ORIGINAL' },
        rastro: { via: 'messages.delete', protocoloId: null, jid: 'pn' },
      },
    ]);
  });

  it('apagada: messages.delete sem fromMe fica com autor desconhecido', () => {
    expect(interpretarWebhook({ event: 'messages.delete', data: { remoteJid: '5511987654321@s.whatsapp.net', id: 'X' } })).toEqual([
      { tipo: 'apagada', alvo: { telefone: '5511987654321', fromMe: null, externoId: 'X' }, rastro: { via: 'messages.delete', protocoloId: null, jid: 'pn' } },
    ]);
  });

  it('messages.edited com o protocolMessage cru (sem envelope): autor desconhecido, ignorado com alerta', () => {
    // A key do protocolMessage é escrita por quem enviou a edição: não diz quem foi.
    const rastro = { via: 'messages.edited', protocoloId: null, jid: 'ausente' };
    expect(interpretarWebhook(fixture('edited'))).toEqual([
      {
        tipo: 'ignorado',
        motivo: 'messages.edited sem envelope: autor desconhecido',
        alertar: true,
        alteracao: { acao: 'editar', alvoId: '3EB0ORIGINAL', fromMe: null, rastro },
      },
    ]);
    // REVOKE também chega como messages.edited (type 0).
    expect(
      interpretarWebhook({ event: 'messages.edited', data: { key: { id: 'X1', fromMe: true, remoteJid: '1@s.whatsapp.net' }, type: 0 } }),
    ).toEqual([
      {
        tipo: 'ignorado',
        motivo: 'messages.edited sem envelope: autor desconhecido',
        alertar: true,
        alteracao: { acao: 'apagar', alvoId: 'X1', fromMe: null, rastro },
      },
    ]);
  });

  it('messages.edited com envelope: usa remoteJid e fromMe de fora', () => {
    const envelope = (fromMe: boolean) => ({
      event: 'messages.edited',
      data: {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'PROTO', fromMe },
        message: { protocolMessage: { key: { id: 'ORIG', remoteJid: '5511900000000@s.whatsapp.net', fromMe: true }, type: 14, editedMessage: { conversation: 'novo' } } },
        messageTimestamp: 1765195200,
      },
    });
    expect(interpretarWebhook(envelope(false))).toEqual([
      {
        tipo: 'editada',
        alvo: { telefone: '5511987654321', fromMe: false, externoId: 'ORIG' },
        texto: 'novo',
        editadaEm: new Date(1765195200 * 1000),
        rastro: { via: 'messages.edited', protocoloId: 'PROTO', jid: 'pn' },
      },
    ]);
    expect(interpretarWebhook(envelope(true))).toMatchObject([{ tipo: 'editada', alvo: { telefone: '5511987654321', fromMe: true } }]);
  });

  it('editada: upsert com editedMessage.message.protocolMessage (legenda)', () => {
    const [ev] = interpretarWebhook({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: '5511987654321@s.whatsapp.net', id: 'E1', fromMe: false },
        message: {
          editedMessage: {
            message: {
              protocolMessage: { key: { id: 'ORIG' }, type: 14, editedMessage: { imageMessage: { caption: 'legenda nova' } } },
            },
          },
        },
        messageTimestamp: 1765195200,
      },
    });
    expect(ev).toMatchObject({ tipo: 'editada', alvo: { telefone: '5511987654321', fromMe: false, externoId: 'ORIG' }, texto: 'legenda nova' });
  });
});

describe('lerVcard', () => {
  it('nome de N quando não há FN; linhas dobradas; escape', () => {
    expect(lerVcard('BEGIN:VCARD\nN:Silva;Maria;;;\nTEL;waid=5511987654321:+55 11 9876\n 5-4321\nEND:VCARD')).toEqual({
      nome: 'Maria Silva',
      telefones: [{ exibicao: '+55 11 98765-4321', numero: '5511987654321', whatsapp: true }],
    });
    expect(lerVcard('FN:Loja\\, Centro')).toEqual({ nome: 'Loja, Centro', telefones: [] });
    expect(lerVcard('', 'Reserva')).toEqual({ nome: 'Reserva', telefones: [] });
    expect(lerVcard('')).toBeNull();
  });

  it('TEL sem waid: número só com DDI (+ ou 55 com 12 ou 13 dígitos); sem DDI, só o texto', () => {
    const tel = (v: string) => lerVcard(`FN:X\nTEL:${v}`)!.telefones[0];
    expect(tel('+55 11 98765-4321')).toEqual({ exibicao: '+55 11 98765-4321', numero: '5511987654321', whatsapp: false });
    expect(tel('+1 415 555 0100')).toMatchObject({ numero: '14155550100' });
    expect(tel('5511987654321')).toMatchObject({ numero: '5511987654321' });
    expect(tel('551133334444')).toMatchObject({ numero: '551133334444' });
    expect(tel('(11) 98765-4321')).toEqual({ exibicao: '(11) 98765-4321', numero: null, whatsapp: false });
    expect(tel('11987654321')).toMatchObject({ numero: null });
    expect(tel('98765-4321')).toMatchObject({ numero: null });
    expect(tel('55119876543210')).toMatchObject({ numero: null });
  });
});

describe('lerData', () => {
  it('ISO, segundos e milissegundos', () => {
    expect(lerData('2026-12-09T17:32:10.000Z')).toEqual(new Date('2026-12-09T17:32:10.000Z'));
    expect(lerData(1765195200)).toEqual(new Date(1765195200 * 1000));
    expect(lerData('1765195200000')).toEqual(new Date(1765195200000));
    expect(lerData('x')).toBeNull();
  });
});
