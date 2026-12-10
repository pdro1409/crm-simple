import { describe, expect, it } from 'vitest';
import { ErroApi } from '../erros.js';
import { ErroProvedor } from '../whatsapp/provedor.js';
import {
  ErroBanco,
  casarOpcao,
  codigoErro,
  decidirEsperaResposta,
  ehLeasePerdido,
  esperaVenceu,
  lerEsperando,
  type Esperando,
  primeiroNome,
  renderizarTexto,
  textoDoMenu,
} from './motor.js';

describe('variáveis da mensagem', () => {
  it('troca nome, primeiro nome e responsável', () => {
    expect(
      renderizarTexto('Oi {{primeiro_nome}}! {{nome}}, falo com {{ responsavel }}.', {
        nome: '  Maria  da Silva ',
        responsavel: 'Ana',
      }),
    ).toBe('Oi Maria! Maria  da Silva, falo com Ana.');
  });

  it('sem nome usa textoSemNome; sem textoSemNome vira vazio', () => {
    expect(renderizarTexto('Oi {{primeiro_nome}}, tudo bem?', { nome: null, responsavel: null }, 'cliente')).toBe(
      'Oi cliente, tudo bem?',
    );
    expect(renderizarTexto('Oi {{nome}}, tudo bem?', { nome: '   ', responsavel: null })).toBe('Oi , tudo bem?');
  });

  it('sem responsável vira vazio; chave desconhecida fica como está', () => {
    expect(renderizarTexto('{{responsavel}}|{{cidade}}', { nome: 'X', responsavel: null }, 'cliente')).toBe('|{{cidade}}');
  });

  it('primeiroNome', () => {
    expect(primeiroNome(' João  Pedro ')).toBe('João');
  });
});

describe('esperas (relógio do banco)', () => {
  // Formato que o banco grava (timestamptz em JSON).
  const resposta: Esperando = { tipo: 'resposta', desde: '2026-12-08T12:00:00+00:00', ate: '2026-12-08T13:00:00+00:00' };
  const tempo: Esperando = { tipo: 'tempo', desde: '2026-12-08T12:00:00+00:00', ate: '2026-12-08T12:01:00+00:00' };

  it('esperar resposta: respondeu, não respondeu e continuar', () => {
    expect(decidirEsperaResposta(resposta, '2026-12-08T12:10:00+00:00', true)).toBe('respondeu');
    expect(decidirEsperaResposta(resposta, '2026-12-08T12:10:00+00:00', false)).toBe('continuar');
    expect(decidirEsperaResposta(resposta, '2026-12-08T13:00:00+00:00', false)).toBe('nao_respondeu');
    // Resposta no último instante ainda conta como respondeu.
    expect(decidirEsperaResposta(resposta, '2026-12-08T13:00:00+00:00', true)).toBe('respondeu');
  });

  it('esperar tempo vence no instante final', () => {
    expect(esperaVenceu(tempo, '2026-12-08T12:00:59.999+00:00')).toBe(false);
    expect(esperaVenceu(tempo, '2026-12-08T12:01:00+00:00')).toBe(true);
  });

  it('lerEsperando ignora formato desconhecido', () => {
    expect(lerEsperando(null)).toBeNull();
    expect(lerEsperando({ tipo: 'outro', desde: 'a', ate: 'b' })).toBeNull();
    expect(lerEsperando({ tipo: 'resposta', desde: 'a', ate: 'b', extra: 1 })).toEqual({ tipo: 'resposta', desde: 'a', ate: 'b' });
  });

  it('lerEsperando lê o marco de chegada gravado pelo banco', () => {
    expect(lerEsperando({ tipo: 'resposta', desde: 'a', ate: 'b', desde_evento: 42 })).toEqual({
      tipo: 'resposta',
      desde: 'a',
      ate: 'b',
      desdeEvento: 42,
    });
  });
});

describe('erros do banco', () => {
  it('reconhece lease_perdido', () => {
    expect(ehLeasePerdido(new ErroBanco('55000', 'lease_perdido'))).toBe(true);
    expect(ehLeasePerdido(new ErroBanco('55000', 'automacao_ativa'))).toBe(false);
    expect(ehLeasePerdido(new Error('lease_perdido'))).toBe(false);
  });

  it('codigoErro devolve só um código curto (o detalhe fica no log)', () => {
    expect(codigoErro(new ErroBanco('40001', 'could not serialize access due to ... dados internos'))).toBe('banco:40001');
    expect(codigoErro(new ErroBanco(undefined, 'TypeError: fetch failed'))).toBe('banco:desconhecido');
    expect(codigoErro(new ErroProvedor('rede', 'Não foi possível falar com a Evolution em https://x'))).toBe('provedor:rede');
    expect(codigoErro(new ErroApi(500, 'erro_interno', 'Erro interno.'))).toBe('api:erro_interno');
    expect(codigoErro(new Error('segredo'))).toBe('interno');
  });
});

describe('menu de opções', () => {
  const opcoes = [
    { id: 'o1', texto: 'Quero comprar' },
    { id: 'o2', texto: 'Assistência Técnica' },
    { id: 'o3', texto: 'Falar com atendente' },
  ];

  it('texto enviado: texto, linha em branco e opções numeradas', () => {
    expect(textoDoMenu('Olá! Escolha:\n', opcoes)).toBe('Olá! Escolha:\n\n1 - Quero comprar\n2 - Assistência Técnica\n3 - Falar com atendente');
  });

  it('aceita o número (com pontuação) ou o texto, sem maiúsculas, acentos e espaços', () => {
    expect(casarOpcao('2', opcoes)).toBe('o2');
    expect(casarOpcao(' 3. ', opcoes)).toBe('o3');
    expect(casarOpcao('1)', opcoes)).toBe('o1');
    expect(casarOpcao('assistencia   tecnica', opcoes)).toBe('o2');
    expect(casarOpcao('QUERO COMPRAR!', opcoes)).toBe('o1');
    expect(casarOpcao('2 - Assistência Técnica', opcoes)).toBe('o2');
  });

  it('não bate: número fora da lista, texto parcial, vazio', () => {
    expect(casarOpcao('4', opcoes)).toBeNull();
    expect(casarOpcao('0', opcoes)).toBeNull();
    expect(casarOpcao('quero', opcoes)).toBeNull();
    expect(casarOpcao('quero comprar um notebook', opcoes)).toBeNull();
    expect(casarOpcao('   ', opcoes)).toBeNull();
    expect(casarOpcao('', opcoes)).toBeNull();
  });
});
