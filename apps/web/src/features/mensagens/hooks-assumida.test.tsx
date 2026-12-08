import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../config/hooks', () => ({
  useMapaMembros: () => new Map([['u-outro', { nome: 'Bia' }], ['u-terceiro', { nome: 'Caio' }]]),
}))

import { situacaoAssumida, useAssumidaPorOutro } from './hooks-assumida'
import { chaveTransferidaPorMim, type ConversaDetalhe } from './hooks-conversas'

const EU = 'u-eu'

const conversa = (responsavel: string | null): ConversaDetalhe =>
  ({
    id: 'cv1',
    conexao_id: 'cx1',
    lead_id: 'l1',
    responsavel_id: responsavel,
    lead: { id: 'l1', nome: 'Lead', telefone: '5511999999999', foto_path: null },
  }) as unknown as ConversaDetalhe

function montar(opcoes: { admin?: boolean; verTodas?: boolean; inicial?: string | null } = {}) {
  const qc = new QueryClient()
  const permissoes = new Map([['cx1', { verTodas: opcoes.verTodas ?? false }]])
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const r = renderHook(
    ({ c }) => useAssumidaPorOutro(c, { usuarioId: EU, admin: opcoes.admin ?? false }, permissoes),
    { wrapper, initialProps: { c: conversa(opcoes.inicial === undefined ? EU : opcoes.inicial) } },
  )
  return { qc, r }
}

describe('situacaoAssumida', () => {
  const base = { inicial: EU, euId: EU, admin: false, verTodas: false, transferidaPorMimPara: null }
  it('sem mudança, ou assumida por mim: nada', () => {
    expect(situacaoAssumida({ ...base, atual: EU })).toEqual({ assumida: false, bloqueada: false })
    expect(situacaoAssumida({ ...base, inicial: 'u-outro', atual: EU })).toEqual({ assumida: false, bloqueada: false })
    expect(situacaoAssumida({ ...base, atual: null })).toEqual({ assumida: false, bloqueada: false })
  })
  it('outra pessoa assumiu: bloqueia só quem deixa de ver', () => {
    expect(situacaoAssumida({ ...base, atual: 'u-outro' })).toEqual({ assumida: true, bloqueada: true })
    expect(situacaoAssumida({ ...base, atual: 'u-outro', admin: true })).toEqual({ assumida: true, bloqueada: false })
    expect(situacaoAssumida({ ...base, atual: 'u-outro', verTodas: true })).toEqual({ assumida: true, bloqueada: false })
  })
  it('transferida por mim: não é "assumida por outra pessoa"', () => {
    expect(situacaoAssumida({ ...base, atual: 'u-outro', transferidaPorMimPara: 'u-outro' })).toEqual({
      assumida: false,
      bloqueada: false,
    })
  })
})

describe('useAssumidaPorOutro', () => {
  it('atendente sem ver_todas: outra pessoa assume → faixa e bloqueio', () => {
    const { r } = montar()
    expect(r.result.current).toEqual({ nome: null, bloqueada: false })
    r.rerender({ c: conversa('u-outro') })
    expect(r.result.current).toEqual({ nome: 'Bia', bloqueada: true })
  })

  it('com ver_todas no número: avisa, mas não bloqueia', () => {
    const { r } = montar({ verTodas: true })
    r.rerender({ c: conversa('u-outro') })
    expect(r.result.current).toEqual({ nome: 'Bia', bloqueada: false })
  })

  it('admin: não bloqueia', () => {
    const { r } = montar({ admin: true, inicial: null })
    r.rerender({ c: conversa('u-outro') })
    expect(r.result.current).toEqual({ nome: 'Bia', bloqueada: false })
  })

  it('transferência feita por mim: nem faixa nem bloqueio; outra mudança depois volta a contar', () => {
    const { qc, r } = montar()
    act(() => {
      qc.setQueryData(chaveTransferidaPorMim('cv1'), 'u-outro')
    })
    r.rerender({ c: conversa('u-outro') })
    expect(r.result.current).toEqual({ nome: null, bloqueada: false })

    r.rerender({ c: conversa('u-terceiro') })
    expect(r.result.current).toEqual({ nome: 'Caio', bloqueada: true })
  })
})
