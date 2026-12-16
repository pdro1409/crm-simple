import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AvisoSistema } from '../mensagens/AvisoSistema'
import { avisosDeEventos } from './avisos'
import { descreverEvento, esperaEncerradaPorPrazo, textoDasPartes, type EventoConversa } from './eventos'
import { pilulaEspera } from './espera'

const membros = new Map([
  ['u-lara', 'Atendente Teste'],
  ['u-bia', 'Bia'],
])
const ctx = { nomeMembro: (id: string) => membros.get(id) ?? null }

const ev = (tipo: EventoConversa['tipo'], extra: Partial<EventoConversa> = {}): EventoConversa => ({
  id: 'e1',
  conversa_id: 'c1',
  lead_id: 'l1',
  tipo,
  usuario_id: 'u-lara',
  dados: {},
  criado_em: '2026-12-16T15:00:00',
  ...extra,
})

const texto = (e: EventoConversa, c: Parameters<typeof descreverEvento>[1] = ctx) => {
  const d = descreverEvento(e, c)
  return d ? textoDasPartes(d.partes) : null
}

describe('descreverEvento (evento → texto)', () => {
  it('atendimento iniciado e finalizado; a abertura da migração não aparece', () => {
    expect(texto(ev('atendimento_iniciado', { usuario_id: null, dados: { numero: 14812 } }))).toBe('Atendimento #14812 iniciado')
    expect(texto(ev('atendimento_iniciado', { usuario_id: null, dados: { numero: 3, motivo: 'migracao' } }))).toBeNull()
    expect(texto(ev('atendimento_finalizado', { dados: { numero: 14803 } }))).toBe('Atendente Teste finalizou o atendimento #14803')
    expect(texto(ev('atendimento_finalizado', { usuario_id: null, dados: { numero: 7 } }))).toBe('Automação finalizou o atendimento #7')
  })

  it('espera: com e sem prazo; encerrada pelo prazo ou porque o lead respondeu', () => {
    expect(texto(ev('espera_iniciada', { dados: { espera_ate: '2026-12-17T09:00:00' } }))).toBe(
      'Atendente Teste colocou em espera até 17/12/2026 09:00',
    )
    expect(texto(ev('espera_iniciada', { dados: { espera_ate: null } }))).toBe('Atendente Teste colocou em espera')
    expect(texto(ev('espera_encerrada', { usuario_id: null, dados: { motivo: 'prazo' } }))).toBe('Espera encerrada')
    expect(texto(ev('espera_encerrada', { usuario_id: null, dados: { motivo: 'lead_escreveu' } }))).toBe(
      'Espera encerrada · o lead respondeu',
    )
    expect(esperaEncerradaPorPrazo(ev('espera_encerrada', { dados: { motivo: 'prazo' } }))).toBe(true)
    expect(esperaEncerradaPorPrazo(ev('espera_encerrada', { dados: { motivo: 'lead_escreveu' } }))).toBe(false)
  })

  it('retomada, arquivada, desarquivada, reaberto e atendente alterado', () => {
    expect(texto(ev('retomada'))).toBe('Atendente Teste retomou o atendimento')
    expect(texto(ev('retomada', { usuario_id: null, dados: { motivo: 'celular' } }))).toBe('Atendimento retomado pelo celular')
    expect(texto(ev('arquivada'))).toBe('Atendente Teste arquivou a conversa')
    expect(texto(ev('desarquivada'))).toBe('Atendente Teste desarquivou a conversa')
    expect(texto(ev('reaberto', { dados: { numero: 15 } }))).toBe('Atendente Teste reabriu o atendimento #15')
    expect(texto(ev('atendente_alterado', { dados: { responsavel_para: 'u-bia' } }))).toBe('Atendente alterado para Bia')
    expect(texto(ev('atendente_alterado', { dados: { responsavel_para: 'u-bia' } }), { ...ctx, conexao: 'Nativa' })).toBe(
      'Atendente da conversa da conexão Nativa alterado para Bia',
    )
    expect(texto(ev('atendente_alterado', { dados: { responsavel_para: null } }))).toBe('Atendente removido')
    expect(texto(ev('arquivada', { usuario_id: 'u-saiu' }))).toBe('Ex-atendente arquivou a conversa')
  })
})

describe('avisosDeEventos (pílulas do chat)', () => {
  it('um aviso por evento visível, com o nome em negrito', () => {
    const avisos = avisosDeEventos(
      [
        ev('atendimento_iniciado', { id: 'a', usuario_id: null, dados: { numero: 1, motivo: 'migracao' } }),
        ev('atendimento_finalizado', { id: 'b', dados: { numero: 14803 } }),
      ],
      ctx,
    )
    expect(avisos.map((a) => a.id)).toEqual(['b'])
    render(<AvisoSistema data={avisos[0]!.criado_em} conteudo={avisos[0]!.conteudo} icone={avisos[0]!.icone} />)
    expect(screen.getByTestId('aviso-sistema')).toHaveTextContent('Atendente Teste finalizou o atendimento #14803')
    expect(screen.getByText('Atendente Teste').tagName).toBe('STRONG')
  })
})

describe('pilulaEspera', () => {
  const agora = new Date(2026, 11, 16, 15, 0)
  const desde = (min: number) => new Date(agora.getTime() - min * 60_000).toISOString()
  it('minutos até 1 h, horas depois; azul até 2 h', () => {
    expect(pilulaEspera({ aguardando_desde: desde(0), situacao: 'aberta' }, agora)).toEqual({ texto: '1m', atrasada: false })
    expect(pilulaEspera({ aguardando_desde: desde(12), situacao: 'aberta' }, agora)).toEqual({ texto: '12m', atrasada: false })
    expect(pilulaEspera({ aguardando_desde: desde(120), situacao: 'em_espera' }, agora)).toEqual({ texto: '2h', atrasada: false })
    expect(pilulaEspera({ aguardando_desde: desde(121), situacao: 'aberta' }, agora)).toEqual({ texto: '2h', atrasada: true })
    expect(pilulaEspera({ aguardando_desde: desde(119 * 60), situacao: 'aberta' }, agora)).toEqual({ texto: '119h', atrasada: true })
  })
  it('sem espera, finalizada ou arquivada: nada', () => {
    expect(pilulaEspera({ aguardando_desde: null, situacao: 'aberta' }, agora)).toBeNull()
    expect(pilulaEspera({ aguardando_desde: desde(5), situacao: 'finalizada' }, agora)).toBeNull()
    expect(pilulaEspera({ aguardando_desde: desde(5), situacao: 'arquivada' }, agora)).toBeNull()
  })
})
