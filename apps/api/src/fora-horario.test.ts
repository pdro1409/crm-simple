import { describe, expect, it } from 'vitest';
import {
  MENSAGEM_FORA_HORARIO_PADRAO,
  formatarProximaAbertura,
  montarRespostaForaHorario,
  primeiroNome,
} from './fora-horario.js';

// 09/12/2026 é quarta-feira. Horários com -03:00 (Brasília).
const agora = new Date('2026-12-09T22:00:00-03:00');

describe('formatarProximaAbertura', () => {
  it('mesmo dia: "hoje às 14h"', () => {
    expect(formatarProximaAbertura(new Date('2026-12-09T14:00:00-03:00'), new Date('2026-12-09T12:30:00-03:00'))).toBe(
      'hoje às 14h',
    );
  });

  it('dia seguinte: "amanhã às 8h"', () => {
    expect(formatarProximaAbertura(new Date('2026-12-10T08:00:00-03:00'), agora)).toBe('amanhã às 8h');
  });

  it('minutos aparecem: "amanhã às 8h30"', () => {
    expect(formatarProximaAbertura(new Date('2026-12-10T08:30:00-03:00'), agora)).toBe('amanhã às 8h30');
  });

  it('até 6 dias: dia da semana', () => {
    expect(formatarProximaAbertura(new Date('2026-12-14T08:00:00-03:00'), agora)).toBe('segunda às 8h');
    expect(formatarProximaAbertura(new Date('2026-12-12T09:00:00-03:00'), agora)).toBe('sábado às 9h');
    expect(formatarProximaAbertura(new Date('2026-12-15T13:00:00-03:00'), agora)).toBe('terça às 13h');
  });

  it('7 dias ou mais: a data', () => {
    expect(formatarProximaAbertura(new Date('2026-12-16T08:00:00-03:00'), agora)).toBe('em 16/12 às 8h');
    expect(formatarProximaAbertura(new Date('2026-12-22T14:00:00-03:00'), agora)).toBe('em 22/12 às 14h');
  });

  it('usa o dia de Brasília, não o de UTC', () => {
    // 23:30 de Brasília já é o dia seguinte em UTC; a abertura às 8h do dia 10 continua sendo "amanhã".
    expect(formatarProximaAbertura(new Date('2026-12-10T08:00:00-03:00'), new Date('2026-12-09T23:30:00-03:00'))).toBe(
      'amanhã às 8h',
    );
    // 00:30 do dia 10: abre às 8h do mesmo dia.
    expect(formatarProximaAbertura(new Date('2026-12-10T08:00:00-03:00'), new Date('2026-12-10T00:30:00-03:00'))).toBe(
      'hoje às 8h',
    );
  });

  it('virada de ano e de mês', () => {
    expect(formatarProximaAbertura(new Date('2027-01-04T08:00:00-03:00'), new Date('2026-12-31T20:00:00-03:00'))).toBe(
      'segunda às 8h',
    );
    expect(formatarProximaAbertura(new Date('2027-01-01T09:00:00-03:00'), new Date('2026-12-31T20:00:00-03:00'))).toBe(
      'amanhã às 9h',
    );
  });

  it('horas especiais', () => {
    expect(formatarProximaAbertura(new Date('2026-12-10T00:00:00-03:00'), agora)).toBe('amanhã à meia-noite');
    expect(formatarProximaAbertura(new Date('2026-12-10T12:00:00-03:00'), agora)).toBe('amanhã ao meio-dia');
    expect(formatarProximaAbertura(new Date('2026-12-10T01:00:00-03:00'), agora)).toBe('amanhã à 1h');
    expect(formatarProximaAbertura(new Date('2026-12-10T01:30:00-03:00'), agora)).toBe('amanhã à 1h30');
    expect(formatarProximaAbertura(new Date('2026-12-10T02:00:00-03:00'), agora)).toBe('amanhã às 2h');
  });

  it('meia-noite e meia: "à 0h30"', () => {
    expect(formatarProximaAbertura(new Date('2026-12-10T00:30:00-03:00'), agora)).toBe('amanhã à 0h30');
  });

  it('sem abertura: "em breve"', () => {
    expect(formatarProximaAbertura(null, agora)).toBe('em breve');
    expect(formatarProximaAbertura(new Date('x'), agora)).toBe('em breve');
  });
});

describe('primeiroNome', () => {
  it('pega o primeiro nome', () => {
    expect(primeiroNome('Maria da Silva')).toBe('Maria');
    expect(primeiroNome('  João  ')).toBe('João');
  });

  it('sem nome: "tudo bem"', () => {
    expect(primeiroNome(null)).toBe('tudo bem');
    expect(primeiroNome('   ')).toBe('tudo bem');
  });
});

describe('montarRespostaForaHorario', () => {
  it('troca as variáveis do texto padrão', () => {
    expect(
      montarRespostaForaHorario(MENSAGEM_FORA_HORARIO_PADRAO, {
        nome: 'Maria Silva',
        proximaAbertura: new Date('2026-12-10T08:00:00-03:00'),
        agora,
      }),
    ).toBe('Olá, Maria! Nosso horário de atendimento já encerrou. Voltamos amanhã às 8h e respondemos assim que possível.');
  });

  it('sem nome e variável repetida', () => {
    expect(
      montarRespostaForaHorario('Olá, {nome}! {nome} {proxima_abertura} {outra}', {
        nome: null,
        proximaAbertura: null,
        agora,
      }),
    ).toBe('Olá, tudo bem! tudo bem em breve {outra}');
  });
});
