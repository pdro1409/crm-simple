import { describe, expect, it } from 'vitest'
import { FILTROS_INICIAIS, type FiltrosInbox } from './filtros'
import { filtrosDaUrl, urlDosFiltros } from './filtros-url'

const U1 = '00000000-0000-4000-8000-000000000001'
const U2 = '00000000-0000-4000-8000-000000000002'
const F = (over: Partial<FiltrosInbox>): FiltrosInbox => ({ ...FILTROS_INICIAIS, ...over })
const daUrl = (s: string) => filtrosDaUrl(new URLSearchParams(s))

describe('filtros na URL', () => {
  it('URL vazia: filtros iniciais', () => {
    expect(daUrl('')).toEqual(FILTROS_INICIAIS)
    expect(urlDosFiltros(FILTROS_INICIAIS).toString()).toBe('')
  })

  it('ida e volta com tudo', () => {
    const f = F({
      busca: 'Ana',
      atendentes: ['sem', U1],
      etapas: [U1, U2],
      status: 'aguardando',
      periodo: 'personalizado',
      de: '2026-12-01',
      ate: '2026-12-09',
      conexoes: [U2],
      tags: [U1],
    })
    const url = urlDosFiltros(f)
    expect(url.get('resp')).toBe(`sem,${U1}`)
    expect(url.get('etapa')).toBe(`${U1},${U2}`)
    expect(filtrosDaUrl(url)).toEqual(f)
    const minhas = F({ escopo: 'minhas', aba: 'em_espera', periodo: 'hoje' })
    expect(urlDosFiltros(minhas).toString()).toBe('aba=em_espera&escopo=minhas&periodo=hoje')
    expect(filtrosDaUrl(urlDosFiltros(minhas))).toEqual(minhas)
  })

  it('valores inválidos são ignorados', () => {
    expect(
      daUrl(`aba=xyz&resp=ana,${U1},),sem&etapa=1,2&status=lixo&periodo=ontem&conexao=abc&tag=${U2},;drop`),
    ).toEqual(F({ atendentes: [U1, 'sem'], tags: [U2] }))
  })

  it('datas: inválidas somem, só valem no personalizado e de > até é trocado', () => {
    expect(daUrl('periodo=personalizado&de=2026-02-30&ate=2026-13-01')).toEqual(F({ periodo: 'personalizado' }))
    expect(daUrl('periodo=hoje&de=2026-12-01')).toEqual(F({ periodo: 'hoje' }))
    expect(daUrl('periodo=personalizado&de=2026-12-09&ate=2026-12-01')).toEqual(
      F({ periodo: 'personalizado', de: '2026-12-01', ate: '2026-12-09' }),
    )
  })

  it('repetidos uma vez só e link antigo aba=sem_responsavel vira a aba Na fila, sem filtro de atendente', () => {
    expect(daUrl(`tag=${U1},${U1.toUpperCase()}`).tags).toEqual([U1])
    expect(daUrl('aba=sem_responsavel')).toEqual(F({ aba: 'na_fila' }))
    expect(daUrl('aba=sem_responsavel&resp=sem')).toEqual(F({ aba: 'na_fila' }))
  })

  it('"Minhas" com atendente na URL fica em "Todas" (os dois não se somam)', () => {
    expect(daUrl(`escopo=minhas&resp=${U1}`)).toEqual(F({ atendentes: [U1] }))
  })

  it('aba de atendimento: padrão Em atendimento (fora da URL); link antigo aba=minhas vira escopo', () => {
    expect(daUrl('aba=arquivadas').aba).toBe('arquivadas')
    expect(daUrl('aba=lixo').aba).toBe('em_atendimento')
    expect(urlDosFiltros(F({ aba: 'em_atendimento' })).has('aba')).toBe(false)
    expect(daUrl('aba=minhas')).toEqual(F({ escopo: 'minhas' }))
  })

  it('CPF/CNPJ não vai para a URL', () => {
    expect(urlDosFiltros(F({ busca: '384.719.265-55' })).has('q')).toBe(false)
    expect(urlDosFiltros(F({ busca: 'Ana' })).get('q')).toBe('Ana')
  })
})
