import { describe, expect, it, vi } from 'vitest'
import { erroDoArquivo, MSG_ARQUIVO_GRANDE } from './hooks'
import { formatarBRL, lerValor, situacaoDaEtapa, somarValores, tituloDoNegocio, valorParaEdicao } from './formato'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const semEspaco = (t: string) => t.replace(/\s/g, ' ')

describe('valor em reais', () => {
  it('formata em BRL', () => {
    expect(semEspaco(formatarBRL(1234.5))).toBe('R$ 1.234,50')
    expect(semEspaco(formatarBRL(0))).toBe('R$ 0,00')
  })

  it('lê o que a pessoa digita', () => {
    expect(lerValor('1.234,56')).toBe(1234.56)
    expect(lerValor('1234,5')).toBe(1234.5)
    expect(lerValor('1234.56')).toBe(1234.56)
    expect(lerValor('2.000')).toBe(2000)
    expect(lerValor('R$ 3.500,00')).toBe(3500)
    expect(lerValor('  ')).toBeNull()
  })

  it('recusa o inválido', () => {
    expect(lerValor('abc')).toBeUndefined()
    expect(lerValor('-5')).toBeUndefined()
    expect(lerValor('1,234')).toBeUndefined()
    expect(lerValor('1000000000000')).toBeUndefined()
  })

  it('edição sem milhar e sem ",00"', () => {
    expect(valorParaEdicao(1500)).toBe('1500')
    expect(valorParaEdicao(1500.5)).toBe('1500,50')
    expect(valorParaEdicao(null)).toBe('')
  })

  it('soma em centavos, sem erro de ponto flutuante', () => {
    expect(somarValores([0.1, 0.2, null, 10])).toBe(10.3)
    expect(somarValores([])).toBe(0)
  })
})

describe('título e situação', () => {
  it('sem título, o nome do lead (ou o telefone)', () => {
    expect(tituloDoNegocio('  Plano anual ', { nome: 'Ana', telefone: '5511987650001' })).toBe('Plano anual')
    expect(tituloDoNegocio(null, { nome: 'Ana', telefone: '5511987650001' })).toBe('Ana')
    expect(tituloDoNegocio('', { nome: null, telefone: '5511987650001' })).toBe('(11) 98765-0001')
  })

  it('situação pelo tipo da etapa', () => {
    expect(situacaoDaEtapa('normal')).toBe('aberto')
    expect(situacaoDaEtapa('ganho')).toBe('ganho')
    expect(situacaoDaEtapa('perdido')).toBe('perdido')
  })
})

describe('arquivo antes de enviar', () => {
  it('acima de 20 MB e formato fora da lista', () => {
    expect(erroDoArquivo({ size: 21 * 1024 * 1024, type: 'application/pdf', name: 'a.pdf' })).toBe(MSG_ARQUIVO_GRANDE)
    expect(erroDoArquivo({ size: 10, type: 'video/mp4', name: 'a.mp4' })).toMatch(/Formato não aceito/)
    expect(erroDoArquivo({ size: 10, type: 'application/pdf', name: 'a.pdf' })).toBeNull()
    expect(erroDoArquivo({ size: 10, type: '', name: 'planilha.xlsx' })).toBeNull()
  })
})
