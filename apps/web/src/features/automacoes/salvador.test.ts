import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import { Salvador, type CorpoSalvar, type Documento, type EstadoSalvamento } from './salvador'

const BASE = '2026-12-08T13:54:12.123456+00:00'
const doc: Documento = {
  nome: 'Boas-vindas',
  grafo: { nos: [{ id: 'gatilho', tipo: 'gatilho', config: { tipo: 'manual' }, posicao: { x: 0, y: 0 } }], arestas: [] },
  reentrada: 'apos_terminar',
  saida: {},
}
const com = (mudanca: Partial<Documento>): Documento => ({ ...doc, ...mudanca })

let estados: EstadoSalvamento['tipo'][]
let enviar: ReturnType<typeof vi.fn<(c: CorpoSalvar) => Promise<{ atualizadoEm: string }>>>
let online: boolean

function criar() {
  return new Salvador({
    base: BASE,
    salvo: doc,
    enviar,
    aoMudar: (e) => estados.push(e.tipo),
    espera: 800,
    online: () => online,
    agora: () => new Date(2026, 11, 8, 13, 54),
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  estados = []
  online = true
  let n = 0
  enviar = vi.fn(async () => ({ atualizadoEm: `2026-12-08T13:55:0${++n}.000001+00:00` }))
})
afterEach(() => vi.useRealTimers())

describe('Salvador', () => {
  it('debounce: rajada de mudanças vira um PATCH 800 ms depois da última', async () => {
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(500)
    s.atualizar(com({ reentrada: 'reiniciar' }))
    await vi.advanceTimersByTimeAsync(799)
    expect(enviar).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(enviar.mock.calls[0]![0]).toMatchObject({ reentrada: 'reiniciar', baseAtualizadoEm: BASE })
    expect(s.estado).toMatchObject({ tipo: 'salvo' })
    expect(s.sujo).toBe(false)
  })

  it('a base vem exatamente da resposta anterior (microssegundos intactos)', async () => {
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    s.atualizar(com({ reentrada: 'reiniciar' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(enviar.mock.calls[1]![0].baseAtualizadoEm).toBe('2026-12-08T13:55:01.000001+00:00')
    expect(s.base).toBe('2026-12-08T13:55:02.000001+00:00')
  })

  it('o nome só vai quando mudou (não desfaz a renomeação de outra pessoa)', async () => {
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(enviar.mock.calls[0]![0]).not.toHaveProperty('nome')
    s.atualizar(com({ reentrada: 'uma_vez', nome: 'Novo nome' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(enviar.mock.calls[1]![0]).toMatchObject({ nome: 'Novo nome' })
  })

  it('voltar ao que está salvo cancela o envio', async () => {
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    s.atualizar(doc)
    await vi.advanceTimersByTimeAsync(2000)
    expect(enviar).not.toHaveBeenCalled()
    expect(estados).toEqual(['pendente', 'ocioso'])
  })

  it('409 para o autosave até "Manter o meu" (forcar) ou "Recarregar" (redefinir)', async () => {
    enviar.mockRejectedValueOnce(
      new ApiError(409, 'rascunho_alterado', 'alterado', { atualizadoPor: { nome: 'Juliana' } }),
    )
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(s.estado).toEqual({ tipo: 'conflito', nome: 'Juliana' })
    expect(s.bloqueado).toBe(true)

    s.atualizar(com({ reentrada: 'reiniciar' }))
    await vi.advanceTimersByTimeAsync(2000)
    expect(enviar).toHaveBeenCalledTimes(1)

    await s.salvar(true)
    expect(enviar).toHaveBeenCalledTimes(2)
    expect(enviar.mock.calls[1]![0]).toMatchObject({ reentrada: 'reiniciar', forcar: true, baseAtualizadoEm: BASE })
    expect(s.estado.tipo).toBe('salvo')

    s.redefinir('2026-12-08T14:00:00.000001+00:00', doc)
    expect(s.estado.tipo).toBe('ocioso')
    expect(s.base).toBe('2026-12-08T14:00:00.000001+00:00')
  })

  it('sem conexão espera a rede voltar e então salva', async () => {
    online = false
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    expect(s.estado.tipo).toBe('offline')
    await vi.advanceTimersByTimeAsync(2000)
    expect(enviar).not.toHaveBeenCalled()
    online = true
    s.voltouOnline()
    await vi.advanceTimersByTimeAsync(0)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(s.estado.tipo).toBe('salvo')
  })

  it('erro comum deixa tentar de novo; 404 vira "não encontrada"', async () => {
    enviar.mockRejectedValueOnce(new ApiError(500, 'erro_interno', 'Falhou'))
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(s.estado.tipo).toBe('erro')
    await s.salvar()
    expect(s.estado.tipo).toBe('salvo')

    enviar.mockRejectedValueOnce(new ApiError(404, 'nao_encontrado', 'Sumiu'))
    s.atualizar(com({ reentrada: 'reiniciar' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(s.estado.tipo).toBe('nao_encontrada')
  })

  it('mudança durante o envio salva de novo depois', async () => {
    let soltar: (v: { atualizadoEm: string }) => void = () => {}
    enviar.mockImplementationOnce(() => new Promise((r) => (soltar = r)))
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    s.atualizar(com({ reentrada: 'reiniciar' }))
    soltar({ atualizadoEm: '2026-12-08T13:56:00.000001+00:00' })
    await vi.advanceTimersByTimeAsync(800)
    expect(enviar).toHaveBeenCalledTimes(2)
    expect(enviar.mock.calls[1]![0]).toMatchObject({ reentrada: 'reiniciar', baseAtualizadoEm: '2026-12-08T13:56:00.000001+00:00' })
  })

  it('descarregar espera o que falta antes de publicar ou sair', async () => {
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await expect(s.descarregar()).resolves.toBe(true)
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('rede caída com o navegador online: "Não salvo", tenta de novo sozinho com espera crescente', async () => {
    enviar
      .mockRejectedValueOnce(new ApiError(0, 'rede', 'Sem conexão com o servidor.'))
      .mockRejectedValueOnce(new ApiError(503, 'indisponivel', 'Indisponível'))
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(s.estado).toEqual({ tipo: 'erro', mensagem: 'Sem resposta do servidor.' })
    await vi.advanceTimersByTimeAsync(1999)
    expect(enviar).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(enviar).toHaveBeenCalledTimes(2)
    expect(s.estado.tipo).toBe('erro')
    await vi.advanceTimersByTimeAsync(3999)
    expect(enviar).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(enviar).toHaveBeenCalledTimes(3)
    expect(s.estado.tipo).toBe('salvo')
  })

  it('erro de rede com o navegador offline continua "Sem conexão" e não tenta sozinho', async () => {
    enviar.mockImplementationOnce(async () => {
      online = false
      throw new ApiError(0, 'rede', 'Sem conexão com o servidor.')
    })
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(s.estado.tipo).toBe('offline')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('descarregar tenta salvar de novo uma vez quando o último envio falhou e há rede', async () => {
    enviar.mockRejectedValueOnce(new ApiError(0, 'rede', 'Sem conexão com o servidor.'))
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(s.estado.tipo).toBe('erro')
    await expect(s.descarregar()).resolves.toBe(true)
    expect(enviar).toHaveBeenCalledTimes(2)

    enviar.mockRejectedValue(new ApiError(0, 'rede', 'Sem conexão com o servidor.'))
    s.atualizar(com({ reentrada: 'reiniciar' }))
    await expect(s.descarregar()).resolves.toBe(false)
    expect(enviar).toHaveBeenCalledTimes(4)
  })

  it('pausado não envia; retomar agenda o que ficou pendente', async () => {
    const s = criar()
    s.pausar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(5000)
    expect(enviar).not.toHaveBeenCalled()
    expect(s.estado.tipo).toBe('pendente')
    s.retomar()
    await vi.advanceTimersByTimeAsync(800)
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('confirmarBase com o documento publicado: o que mudou no meio continua sujo e salva com a base nova', async () => {
    const s = criar()
    s.pausar()
    s.atualizar(com({ reentrada: 'reiniciar' }))
    s.confirmarBase('2026-12-08T14:00:00.000001+00:00', doc)
    expect(s.sujo).toBe(true)
    s.retomar()
    await vi.advanceTimersByTimeAsync(800)
    expect(enviar.mock.calls[0]![0]).toMatchObject({ reentrada: 'reiniciar', baseAtualizadoEm: '2026-12-08T14:00:00.000001+00:00' })

    s.confirmarBase('2026-12-08T14:01:00.000001+00:00', com({ reentrada: 'reiniciar' }))
    expect(s.sujo).toBe(false)
    expect(s.estado.tipo).toBe('salvo')
  })

  it('nome renomeado por outra pessoa vale quando não há edição local do nome', () => {
    const s = criar()
    expect(s.nomeDoServidor('Nome novo')).toBe(true)
    expect(s.documentoSalvo.nome).toBe('Nome novo')
    s.atualizar(com({ nome: 'Nome novo' }))
    expect(s.sujo).toBe(false)

    s.atualizar(com({ nome: 'Meu nome' }))
    expect(s.nomeDoServidor('Outro nome')).toBe(false)
    expect(s.sujo).toBe(true)
  })

  it('encerrar: um envio final, sem nova tentativa depois se falhar', async () => {
    enviar.mockRejectedValue(new ApiError(503, 'indisponivel', 'Indisponível'))
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    s.encerrar()
    await vi.advanceTimersByTimeAsync(0)
    expect(enviar).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('encerrar com uma nova tentativa já agendada: cancela', async () => {
    enviar.mockRejectedValueOnce(new ApiError(0, 'rede', 'Sem conexão com o servidor.'))
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(s.estado.tipo).toBe('erro')
    s.descartar()
    s.encerrar()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('reabrir depois de encerrar (StrictMode) religa o autosave; depois de descartar, não', async () => {
    const s = criar()
    s.encerrar()
    s.reabrir()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(enviar).toHaveBeenCalledTimes(1)

    s.descartar()
    s.reabrir()
    s.atualizar(com({ reentrada: 'reiniciar' }))
    await vi.advanceTimersByTimeAsync(5000)
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('retomar mantém o erro e a espera crescente que já valiam', async () => {
    enviar.mockRejectedValueOnce(new ApiError(0, 'rede', 'x')).mockRejectedValueOnce(new ApiError(0, 'rede', 'x'))
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    await vi.advanceTimersByTimeAsync(2000)
    expect(enviar).toHaveBeenCalledTimes(2)
    // Próxima tentativa em 4 s. Pausa e retoma no meio: o estado e o relógio continuam.
    s.pausar()
    await vi.advanceTimersByTimeAsync(1000)
    s.retomar()
    expect(s.estado.tipo).toBe('erro')
    await vi.advanceTimersByTimeAsync(2999)
    expect(enviar).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(enviar).toHaveBeenCalledTimes(3)
  })

  it('nova tentativa que vence durante a pausa roda ao retomar', async () => {
    enviar.mockRejectedValueOnce(new ApiError(0, 'rede', 'x'))
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    s.pausar()
    await vi.advanceTimersByTimeAsync(5000)
    expect(enviar).toHaveBeenCalledTimes(1)
    s.retomar()
    await vi.advanceTimersByTimeAsync(0)
    expect(enviar).toHaveBeenCalledTimes(2)
    expect(s.estado.tipo).toBe('salvo')
  })

  it('confirmarBase com o documento local normalizado termina em "salvo"', () => {
    const s = criar()
    const normalizado = com({ saida: { etapaFinal: true } })
    s.confirmarBase('2026-12-08T14:00:00.000001+00:00', normalizado, normalizado)
    expect(s.sujo).toBe(false)
    expect(s.estado.tipo).toBe('salvo')
    s.atualizar(normalizado)
    expect(s.estado.tipo).toBe('salvo')
  })

  it('encerrar com envio em voo: o que mudou durante o envio vai num último envio, sem novas tentativas', async () => {
    let soltar: (v: { atualizadoEm: string }) => void = () => {}
    enviar.mockImplementationOnce(() => new Promise((r) => (soltar = r)))
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    s.atualizar(com({ reentrada: 'reiniciar' }))
    s.encerrar()
    soltar({ atualizadoEm: '2026-12-08T13:56:00.000001+00:00' })
    await vi.advanceTimersByTimeAsync(0)
    expect(enviar).toHaveBeenCalledTimes(2)
    expect(enviar.mock.calls[1]![0]).toMatchObject({ reentrada: 'reiniciar', baseAtualizadoEm: '2026-12-08T13:56:00.000001+00:00' })

    enviar.mockRejectedValue(new ApiError(503, 'indisponivel', 'x'))
    await vi.advanceTimersByTimeAsync(120_000)
    expect(enviar).toHaveBeenCalledTimes(2)
  })

  it('retomar sem conexão: se a rede voltou e há alteração, salva', async () => {
    online = false
    const s = criar()
    s.pausar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    expect(s.estado.tipo).toBe('offline')
    online = true
    s.retomar()
    await vi.advanceTimersByTimeAsync(0)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(s.estado.tipo).toBe('salvo')
  })

  it('"Manter o meu" que falha por rede repete com forcar (sozinho e no Tentar de novo)', async () => {
    enviar
      .mockRejectedValueOnce(new ApiError(409, 'rascunho_alterado', 'alterado', { atualizadoPor: { nome: 'Juliana' } }))
      .mockRejectedValueOnce(new ApiError(0, 'rede', 'x'))
      .mockRejectedValueOnce(new ApiError(503, 'indisponivel', 'x'))
    const s = criar()
    s.atualizar(com({ reentrada: 'uma_vez' }))
    await vi.advanceTimersByTimeAsync(800)
    expect(s.estado.tipo).toBe('conflito')
    await s.salvar(true)
    expect(s.estado.tipo).toBe('erro')
    await vi.advanceTimersByTimeAsync(2000)
    expect(enviar).toHaveBeenCalledTimes(3)
    expect(enviar.mock.calls[2]![0]).toMatchObject({ forcar: true })
    await s.tentarDeNovo()
    expect(enviar.mock.calls[3]![0]).toMatchObject({ forcar: true })
    expect(s.estado.tipo).toBe('salvo')
  })
})
