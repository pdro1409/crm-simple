import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TITULO_APP, tituloComNaoLidas, useTituloNaoLidas } from './titulo'
import { chaveSom, criarLimitador, deveTocarSom, lerSomLigado, salvarSomLigado } from './regra-som'

const h = vi.hoisted(() => ({ handler: null as null | ((p: unknown) => void), ativo: true, tabelas: [] as string[] }))
vi.mock('@/lib/realtime', () => ({
  useRealtime: (t: string, f: (p: unknown) => void, o: { ativo?: boolean }) => {
    h.tabelas.push(t)
    h.handler = f
    h.ativo = o.ativo ?? true
  },
}))
vi.mock('./som', () => ({ prepararSom: vi.fn(), tocarPlim: vi.fn() }))

import { useAlertaNovasMensagens, useSomNovasMensagens } from './hooks'

describe('título da aba', () => {
  afterEach(() => {
    document.title = TITULO_APP
  })

  it('formata com e sem não lidas', () => {
    expect(tituloComNaoLidas(0)).toBe('Atendy CRM')
    expect(tituloComNaoLidas(3)).toBe('(3) Atendy CRM')
  })

  it('o hook acompanha o total e volta ao normal com zero', () => {
    const { rerender, unmount } = renderHook(({ n }) => useTituloNaoLidas(n), { initialProps: { n: 5 } })
    expect(document.title).toBe('(5) Atendy CRM')
    rerender({ n: 0 })
    expect(document.title).toBe('Atendy CRM')
    rerender({ n: 2 })
    unmount()
    expect(document.title).toBe('Atendy CRM')
  })
})

const doLead = { direcao: 'entrada', origem: 'lead', tipo: 'texto', conversa_id: 'c2' }

describe('deveTocarSom', () => {
  const base = { conversaAberta: 'c1', abaOculta: false, ligado: true }

  it('toca para mensagem do lead em outra conversa', () => {
    expect(deveTocarSom({ ...base, mensagem: doLead })).toBe(true)
  })

  it('na conversa aberta, só toca com a aba oculta', () => {
    const daAberta = { ...doLead, conversa_id: 'c1' }
    expect(deveTocarSom({ ...base, mensagem: daAberta })).toBe(false)
    expect(deveTocarSom({ ...base, mensagem: daAberta, abaOculta: true })).toBe(true)
  })

  it('não toca para envio do CRM, eco do celular nem reação', () => {
    expect(deveTocarSom({ ...base, mensagem: { ...doLead, direcao: 'saida', origem: 'crm' } })).toBe(false)
    expect(deveTocarSom({ ...base, mensagem: { ...doLead, direcao: 'saida', origem: 'celular' } })).toBe(false)
    expect(deveTocarSom({ ...base, mensagem: { ...doLead, origem: 'celular' } })).toBe(false)
    expect(deveTocarSom({ ...base, mensagem: { ...doLead, tipo: 'reacao' } })).toBe(false)
  })

  it('não toca com a preferência desligada', () => {
    expect(deveTocarSom({ ...base, abaOculta: true, mensagem: doLead, ligado: false })).toBe(false)
  })
})

describe('criarLimitador', () => {
  it('no máximo um a cada 3 s', () => {
    let t = 1000
    const pode = criarLimitador(3000, () => t)
    expect(pode()).toBe(true)
    expect(pode()).toBe(false)
    t += 2999
    expect(pode()).toBe(false)
    t += 1
    expect(pode()).toBe(true)
  })
})

describe('preferência de som', () => {
  beforeEach(() => localStorage.clear())

  it('ligada por padrão, salva por usuário', () => {
    expect(lerSomLigado('u1')).toBe(true)
    salvarSomLigado('u1', false)
    expect(localStorage.getItem(chaveSom('u1'))).toBe('0')
    expect(lerSomLigado('u1')).toBe(false)
    expect(lerSomLigado('u2')).toBe(true)
  })

  it('o hook liga e desliga', () => {
    const { result } = renderHook(() => useSomNovasMensagens('u1'))
    expect(result.current[0]).toBe(true)
    act(() => result.current[1](false))
    expect(result.current[0]).toBe(false)
    expect(lerSomLigado('u1')).toBe(false)
  })
})

describe('useAlertaNovasMensagens', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const insert = (m: object) => ({ eventType: 'INSERT', new: m })

  it('toca uma vez para várias mensagens juntas e de novo depois de 3 s', () => {
    const tocar = vi.fn()
    renderHook(() => useAlertaNovasMensagens({ ligado: true, conversaAberta: 'c1', tocar }))
    h.handler!(insert(doLead))
    h.handler!(insert({ ...doLead, conversa_id: 'c3' }))
    expect(tocar).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(3000)
    h.handler!(insert(doLead))
    expect(tocar).toHaveBeenCalledTimes(2)
  })

  it('ignora UPDATE (status) e mensagem da conversa aberta', () => {
    const tocar = vi.fn()
    renderHook(() => useAlertaNovasMensagens({ ligado: true, conversaAberta: 'c2', tocar }))
    h.handler!({ eventType: 'UPDATE', new: { ...doLead, conversa_id: 'c9' } })
    h.handler!(insert(doLead))
    expect(tocar).not.toHaveBeenCalled()
  })

  it('reação não toca: o alerta só escuta INSERT de mensagens', () => {
    h.tabelas = []
    renderHook(() => useAlertaNovasMensagens({ ligado: true, conversaAberta: 'c1', tocar: vi.fn() }))
    expect(new Set(h.tabelas)).toEqual(new Set(['mensagens']))
  })

  it('desligado: não assina nem toca', () => {
    const tocar = vi.fn()
    renderHook(() => useAlertaNovasMensagens({ ligado: false, conversaAberta: 'c1', tocar }))
    expect(h.ativo).toBe(false)
    h.handler!(insert(doLead))
    expect(tocar).not.toHaveBeenCalled()
  })
})
