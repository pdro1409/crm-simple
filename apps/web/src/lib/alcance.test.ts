import { describe, expect, it, vi } from 'vitest'
import {
  ALCANCE_TOTAL,
  aplicarAlcanceLeads,
  aplicarAlcanceNegocios,
  chaveAlcance,
  embedAlcanceLeads,
  funilNoAlcance,
  funisNoAlcance,
  type Alcance,
} from './alcance'

const F = [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }]
const restrito: Alcance = { leads: 'todos', funilIds: ['f1'] }

function consulta() {
  const q = { eq: vi.fn(() => q), in: vi.fn(() => q) }
  return q
}

describe('funis do alcance', () => {
  it('todos (null) passa tudo; restrito só os incluídos', () => {
    expect(funisNoAlcance(F, ALCANCE_TOTAL)).toBe(F)
    expect(funisNoAlcance(F, restrito).map((f) => f.id)).toEqual(['f1'])
    expect(funilNoAlcance(restrito, 'f2')).toBe(false)
    expect(funilNoAlcance(ALCANCE_TOTAL, 'f2')).toBe(true)
  })

  it('o funil extra (lead aberto na ficha) fica mesmo fora do alcance', () => {
    expect(funisNoAlcance(F, restrito, 'f3').map((f) => f.id)).toEqual(['f1', 'f3'])
    expect(funisNoAlcance(F, { leads: 'todos', funilIds: [] }).map((f) => f.id)).toEqual([])
  })
})

describe('aplicarAlcanceLeads', () => {
  it('todos: não filtra', () => {
    const q = consulta()
    aplicarAlcanceLeads(q, ALCANCE_TOTAL, 'u1')
    aplicarAlcanceLeads(q, restrito, 'u1')
    expect(q.eq).not.toHaveBeenCalled()
    expect(q.in).not.toHaveBeenCalled()
  })

  it('meus: atendente principal = o usuário', () => {
    const q = consulta()
    aplicarAlcanceLeads(q, { leads: 'meus', funilIds: null }, 'u1')
    expect(q.eq).toHaveBeenCalledWith('responsavel_id', 'u1')
  })

  it('dos funis: algum negócio num funil do alcance; sem funil, nenhum lead; vendo todos os funis, só o embed', () => {
    const q = consulta()
    const dosFunis: Alcance = { leads: 'funis', funilIds: ['f1', 'f2'] }
    expect(embedAlcanceLeads(dosFunis)).toBe(', alcance_negocio:negocios!inner(funil_id)')
    aplicarAlcanceLeads(q, dosFunis, 'u1')
    expect(q.in).toHaveBeenLastCalledWith('alcance_negocio.funil_id', ['f1', 'f2'])
    aplicarAlcanceLeads(q, { leads: 'funis', funilIds: [] }, 'u1')
    expect(q.in).toHaveBeenLastCalledWith('alcance_negocio.funil_id', ['00000000-0000-0000-0000-000000000000'])
    const r = consulta()
    aplicarAlcanceLeads(r, { leads: 'funis', funilIds: null }, 'u1')
    expect(r.in).not.toHaveBeenCalled()
    // Vê todos os funis: o embed `!inner` sozinho deixa só os leads com algum negócio.
    expect(embedAlcanceLeads({ leads: 'funis', funilIds: null })).toBe(', alcance_negocio:negocios!inner(funil_id)')
    expect(embedAlcanceLeads({ leads: 'meus', funilIds: ['f1'] })).toBe('')
  })
})

describe('aplicarAlcanceNegocios', () => {
  it('funis do alcance em funil_id; "meus" pelo atendente principal do lead do negócio', () => {
    const q = consulta()
    aplicarAlcanceNegocios(q, { leads: 'meus', funilIds: ['f1'] }, 'u1')
    expect(q.in).toHaveBeenCalledWith('funil_id', ['f1'])
    expect(q.eq).toHaveBeenCalledWith('lead.responsavel_id', 'u1')
  })

  it('total não filtra; leads "todos" com funis restritos filtra só o funil', () => {
    const q = consulta()
    aplicarAlcanceNegocios(q, ALCANCE_TOTAL, 'u1')
    expect(q.in).not.toHaveBeenCalled()
    expect(q.eq).not.toHaveBeenCalled()
    aplicarAlcanceNegocios(q, restrito, 'u1')
    expect(q.in).toHaveBeenCalledWith('funil_id', ['f1'])
    expect(q.eq).not.toHaveBeenCalled()
  })
})

describe('chaveAlcance', () => {
  it('muda com o alcance de leads e com os funis', () => {
    expect(chaveAlcance(ALCANCE_TOTAL)).toBe('todos:*')
    expect(chaveAlcance(restrito)).toBe('todos:f1')
    expect(chaveAlcance({ leads: 'meus', funilIds: ['f1'] })).toBe('meus:f1')
    expect(chaveAlcance({ leads: 'funis', funilIds: ['f1', 'f2'] })).toBe('funis:f1,f2')
    expect(chaveAlcance({ leads: 'funis', funilIds: [] })).toBe('funis:')
  })
})
