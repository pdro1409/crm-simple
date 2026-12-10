import { describe, expect, it } from 'vitest'
import { calcularPeriodo, diaEmSP, inicioDoDiaSP, lerDia, somarDias, type Preset } from './periodo'

/** Período em ISO (UTC) para comparar. */
function iso(preset: Preset, agora: string, datas?: { de: string; ate: string }) {
  const r = calcularPeriodo(preset, new Date(agora), datas)
  if (!r.ok) throw new Error(r.erro)
  return [r.periodo.inicio.toISOString(), r.periodo.fim.toISOString()]
}

describe('dia em São Paulo', () => {
  it('usa o fuso de SP, não o do navegador nem o UTC', () => {
    // 01:30 UTC de 10/12 ainda é 09/12 em SP (UTC−3).
    expect(diaEmSP(new Date('2026-12-10T01:30:00Z'))).toEqual({ ano: 2026, mes: 12, dia: 9 })
    expect(diaEmSP(new Date('2026-12-10T03:00:00Z'))).toEqual({ ano: 2026, mes: 12, dia: 10 })
  })
  it('meia-noite de SP em UTC', () => {
    expect(inicioDoDiaSP({ ano: 2026, mes: 12, dia: 9 }).toISOString()).toBe('2026-12-09T03:00:00.000Z')
  })
  it('meia-noite de SP no antigo horário de verão (UTC−2)', () => {
    expect(inicioDoDiaSP({ ano: 2018, mes: 12, dia: 1 }).toISOString()).toBe('2018-12-01T02:00:00.000Z')
  })
  it('soma dias virando mês e ano', () => {
    expect(somarDias({ ano: 2026, mes: 12, dia: 31 }, 1)).toEqual({ ano: 2027, mes: 1, dia: 1 })
    expect(somarDias({ ano: 2026, mes: 3, dia: 1 }, -1)).toEqual({ ano: 2026, mes: 2, dia: 28 })
  })
  it('lê a data do campo e recusa data impossível', () => {
    expect(lerDia('2026-02-28')).toEqual({ ano: 2026, mes: 2, dia: 28 })
    expect(lerDia('2026-02-30')).toBeNull()
    expect(lerDia('')).toBeNull()
  })
})

describe('calcularPeriodo', () => {
  const agora = '2026-12-09T15:00:00Z' // 12:00 em SP

  it('Hoje: do início do dia ao início de amanhã', () => {
    expect(iso('hoje', agora)).toEqual(['2026-12-09T03:00:00.000Z', '2026-12-10T03:00:00.000Z'])
  })
  it('Hoje, de madrugada em UTC: ainda é o dia anterior em SP', () => {
    expect(iso('hoje', '2026-12-10T02:00:00Z')).toEqual(['2026-12-09T03:00:00.000Z', '2026-12-10T03:00:00.000Z'])
  })
  it('7 dias: hoje e os 6 anteriores', () => {
    expect(iso('7dias', agora)).toEqual(['2026-12-03T03:00:00.000Z', '2026-12-10T03:00:00.000Z'])
  })
  it('7 dias atravessando a virada do mês', () => {
    expect(iso('7dias', '2026-12-02T12:00:00Z')).toEqual(['2026-11-26T03:00:00.000Z', '2026-12-03T03:00:00.000Z'])
  })
  it('Este mês: do dia 1 até o fim de hoje', () => {
    expect(iso('mes', agora)).toEqual(['2026-12-01T03:00:00.000Z', '2026-12-10T03:00:00.000Z'])
  })
  it('Este mês no dia 1 às 00:30 de SP já é dezembro', () => {
    expect(iso('mes', '2026-12-01T03:30:00Z')).toEqual(['2026-12-01T03:00:00.000Z', '2026-12-02T03:00:00.000Z'])
  })
  it('Este mês às 23:30 do último dia em SP (já é dia 1 em UTC)', () => {
    expect(iso('mes', '2026-12-01T02:30:00Z')).toEqual(['2026-11-01T03:00:00.000Z', '2026-12-01T03:00:00.000Z'])
  })
  it('Mês passado: o mês inteiro anterior', () => {
    expect(iso('mes_passado', agora)).toEqual(['2026-11-01T03:00:00.000Z', '2026-12-01T03:00:00.000Z'])
  })
  it('Mês passado em janeiro volta para dezembro do ano anterior', () => {
    expect(iso('mes_passado', '2027-01-15T12:00:00Z')).toEqual(['2026-12-01T03:00:00.000Z', '2027-01-01T03:00:00.000Z'])
  })
  it('Personalizado: as duas datas inclusive', () => {
    expect(iso('personalizado', agora, { de: '2026-11-20', ate: '2026-12-05' })).toEqual([
      '2026-11-20T03:00:00.000Z',
      '2026-12-06T03:00:00.000Z',
    ])
    expect(iso('personalizado', agora, { de: '2026-12-05', ate: '2026-12-05' })).toEqual([
      '2026-12-05T03:00:00.000Z',
      '2026-12-06T03:00:00.000Z',
    ])
  })
  it('Personalizado inválido', () => {
    const erro = (de: string, ate: string) => {
      const r = calcularPeriodo('personalizado', new Date(agora), { de, ate })
      return r.ok ? null : r.erro
    }
    expect(erro('', '2026-12-05')).toBe('Escolha as duas datas')
    expect(erro('2026-12-05', '2026-12-04')).toBe('Data final antes da inicial')
    expect(erro('2025-12-08', '2026-12-09')).toBe('Máximo de 366 dias')
    expect(erro('2025-12-09', '2026-12-09')).toBeNull()
  })
})
