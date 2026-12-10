import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import { linhaDaConsulta } from './hooks'

const lead = {
  id: 'l1',
  nome: 'Ana',
  telefone: '5511987650001',
  ultima_mensagem_em: null,
  criado_em: '2026-12-01T12:00:00Z',
  lead_tags: [],
  conversas: [],
}

describe('linhaDaConsulta (Ganho e Em aberto)', () => {
  it('totais do embed para-um; embeds de filtro saem', () => {
    expect(linhaDaConsulta({ ...lead, totais: { ganho: 1200, em_aberto: 300 }, filtro_negocio: [{}], filtro: [{}] })).toEqual({
      ...lead,
      totais: { ganho: 1200, em_aberto: 300 },
    })
  })

  it('lead sem negócio vem com zeros (e embed ausente não quebra)', () => {
    expect(linhaDaConsulta({ ...lead, totais: { ganho: 0, em_aberto: 0 } }).totais).toEqual({ ganho: 0, em_aberto: 0 })
    expect(linhaDaConsulta({ ...lead, totais: null }).totais).toEqual({ ganho: 0, em_aberto: 0 })
  })
})
