import { afterEach, describe, expect, it, vi } from 'vitest'
import { aoProibido, api, ApiError } from './api'

vi.mock('./supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }))

const resposta = (status: number, corpo: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } }))

afterEach(() => vi.unstubAllGlobals())

describe('aoProibido', () => {
  it('avisa quem escuta quando a API volta 403 (o cargo pode ter mudado)', async () => {
    vi.stubGlobal('fetch', resposta(403, { erro: { codigo: 'sem_permissao', mensagem: 'Sem permissão.' } }))
    const ouvinte = vi.fn()
    const parar = aoProibido(ouvinte)
    await expect(api.post('/api/leads/l1/mover')).rejects.toBeInstanceOf(ApiError)
    expect(ouvinte).toHaveBeenCalledWith('/api/leads/l1/mover')
    parar()
    await expect(api.get('/api/funis')).rejects.toBeInstanceOf(ApiError)
    expect(ouvinte).toHaveBeenCalledTimes(1)
  })

  it('outros erros não avisam', async () => {
    vi.stubGlobal('fetch', resposta(422, { erro: { codigo: 'x', mensagem: 'Inválido.' } }))
    const ouvinte = vi.fn()
    const parar = aoProibido(ouvinte)
    await expect(api.get('/api/x')).rejects.toBeInstanceOf(ApiError)
    expect(ouvinte).not.toHaveBeenCalled()
    parar()
  })

  it('DELETE leva corpo quando dado (apagar cargo com substituto)', async () => {
    const f = resposta(200, { membrosMovidos: 2 })
    vi.stubGlobal('fetch', f)
    await api.delete('/api/cargos/c1', { substitutoId: 'c2' })
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect(init.method).toBe('DELETE')
    expect(init.body).toBe(JSON.stringify({ substitutoId: 'c2' }))
  })
})
