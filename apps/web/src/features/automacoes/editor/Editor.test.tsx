import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactFlowProvider } from '@xyflow/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ApiError } from '@/lib/api'
import type { CorpoSalvar } from '../salvador'
import type { AutomacaoEditor, Grafo } from '../tipos'
import { Editor } from './Editor'

const h = vi.hoisted(() => ({
  salvar: vi.fn(),
  publicar: vi.fn(),
  sucesso: vi.fn(),
  erro: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/online', () => ({ useRede: () => ({ online: true }) }))
vi.mock('sonner', () => ({ toast: { success: h.sucesso, error: h.erro } }))
vi.mock('../../config/hooks', () => ({ useMembros: () => ({ data: [] }) }))
vi.mock('../../conexoes/hooks', () => ({ useConexoes: () => ({ data: [] }) }))
vi.mock('../../funil/hooks-funis', () => ({ useFunis: () => ({ data: [] }) }))
vi.mock('../../tags/hooks', () => ({ useTags: () => ({ data: [] }) }))
vi.mock('../hooks', async (original) => {
  const real = await original<typeof import('../hooks')>()
  const mutacao = () => ({ mutate: vi.fn(), isPending: false })
  return {
    ...real,
    salvarRascunho: (_id: string, corpo: CorpoSalvar) => h.salvar(corpo),
    publicarAutomacao: (_id: string, base: string) => h.publicar(base),
    useGruposAutomacao: () => ({ data: [] }),
    useMoverParaGrupo: mutacao,
    usePausarAtivar: mutacao,
  }
})

const BASE = '2026-12-08T13:54:12.123456+00:00'
const grafo: Grafo = {
  nos: [
    { id: 'gatilho', tipo: 'gatilho', config: { tipo: 'mensagem_recebida' }, posicao: { x: 0, y: 0 } },
    { id: 'msg', tipo: 'enviar_mensagem', config: { tipo: 'texto', texto: 'Oi' }, posicao: { x: 0, y: 150 } },
  ],
  arestas: [{ id: 'a1', origem: 'gatilho', saida: 'padrao', destino: 'msg' }],
}

function automacao(extra: { grafo?: Grafo; reentrada?: 'reiniciar'; atualizado_em?: string } = {}): AutomacaoEditor {
  return {
    id: 'auto-1',
    conta_id: 'ct',
    nome: 'Boas-vindas',
    grupo_id: null,
    status: 'rascunho',
    precisa_revisao: false,
    versao_publicada_id: null,
    excluido_em: null,
    criado_em: BASE,
    atualizado_em: BASE,
    versao: null,
    rascunho: {
      automacao_id: 'auto-1',
      conta_id: 'ct',
      grafo,
      gatilho_tipo: 'mensagem_recebida',
      reentrada: 'apos_terminar',
      saida: {},
      atualizado_em: BASE,
      atualizado_por: 'u1',
      ...extra,
    },
  } as AutomacaoEditor
}

let recarregar: ReturnType<typeof vi.fn<() => Promise<AutomacaoEditor | null>>>

function abrir(a = automacao()) {
  recarregar = vi.fn<() => Promise<AutomacaoEditor | null>>()
  const qc = new QueryClient()
  const router = createMemoryRouter(
    [
      {
        path: '/automacoes/:id',
        element: (
          <ReactFlowProvider>
            <Editor automacao={a} recarregar={recarregar} />
          </ReactFlowProvider>
        ),
      },
      { path: '/automacoes', element: <p>Lista de automações</p> },
    ],
    { initialEntries: ['/automacoes/auto-1'] },
  )
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return router
}

function adiado<T>() {
  let resolver!: (v: T) => void
  let rejeitar!: (e: unknown) => void
  const promessa = new Promise<T>((r, j) => {
    resolver = r
    rejeitar = j
  })
  return { promessa, resolver, rejeitar }
}

const palavra = () => screen.getByLabelText('Palavra-chave') as HTMLInputElement
const publicar = () => screen.getByRole('button', { name: 'Publicar' })

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m22 = 1
      constructor() {}
    },
  )
  h.salvar.mockReset()
  h.publicar.mockReset()
  h.sucesso.mockReset()
  h.erro.mockReset()
  let n = 0
  h.salvar.mockImplementation(async () => ({ atualizadoEm: `2026-12-08T14:00:0${++n}.000001+00:00` }))
})
afterEach(() => vi.unstubAllGlobals())

describe('Editor', () => {
  it('editar durante a publicação: nada se perde, sem conflito consigo mesmo, configs normalizadas aplicadas', async () => {
    const pub = adiado<{ atualizadoEm: string; rascunho: { grafo: Grafo } }>()
    h.publicar.mockReturnValue(pub.promessa)
    abrir()

    await userEvent.click(publicar())
    await waitFor(() => expect(h.publicar).toHaveBeenCalledWith(BASE))

    // Enquanto publica, a pessoa digita a palavra-chave do gatilho.
    await userEvent.type(palavra(), 'orçamento')
    await new Promise((r) => setTimeout(r, 1000))
    expect(h.salvar).not.toHaveBeenCalled()

    // O servidor publicou o que tinha (gatilho sem palavra) e normalizou a mensagem.
    const PUBLICADO = '2026-12-08T13:59:00.000001+00:00'
    await act(async () =>
      pub.resolver({
        atualizadoEm: PUBLICADO,
        rascunho: {
          grafo: {
            ...grafo,
            nos: [
              { ...grafo.nos[0]!, config: { tipo: 'mensagem_recebida', normalizado: true } },
              { ...grafo.nos[1]!, config: { tipo: 'texto', texto: 'Oi', soHorarioComercial: true } },
            ],
          },
        },
      }),
    )
    expect(h.sucesso).toHaveBeenCalledWith('Versão 1 publicada')
    expect(palavra().value).toBe('orçamento')

    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1), { timeout: 2000 })
    const corpo = h.salvar.mock.calls[0]![0] as CorpoSalvar
    expect(corpo.baseAtualizadoEm).toBe(PUBLICADO)
    const nos = new Map(corpo.grafo.nos.map((n) => [n.id, n.config]))
    // O gatilho mudou no meio: fica o que foi digitado. A mensagem não mudou: fica a config normalizada.
    expect(nos.get('gatilho')).toEqual({ tipo: 'mensagem_recebida', palavraChave: 'orçamento' })
    expect(nos.get('msg')).toEqual({ tipo: 'texto', texto: 'Oi', soHorarioComercial: true })
    expect(screen.queryByText(/alterou este fluxo agora/)).not.toBeInTheDocument()
  })

  it('publicar com 422: lista os problemas com texto amigável e marca o nó', async () => {
    h.publicar.mockRejectedValue(
      new ApiError(422, 'grafo_invalido', 'Grafo inválido', {
        erros: [{ noId: 'msg', mensagem: 'config.texto: Required' }, { mensagem: 'O fluxo precisa de um gatilho.' }],
      }),
    )
    abrir(automacao({ grafo: { ...grafo, nos: [grafo.nos[0]!, { ...grafo.nos[1]!, config: { tipo: 'texto', texto: '' } }] } }))
    await userEvent.click(publicar())
    const lista = await screen.findByRole('region', { name: 'Problemas para publicar' })
    expect(within(lista).getByText('2 problemas impedem a publicação')).toBeInTheDocument()
    expect(within(lista).getByText(/Escreva o texto da mensagem/)).toBeInTheDocument()
    expect(within(lista).getByText(/O fluxo precisa de um gatilho/)).toBeInTheDocument()
  })

  it('publicar com 409: faixa de conflito; "Manter o meu" salva forçando', async () => {
    h.publicar.mockRejectedValue(new ApiError(409, 'rascunho_alterado', 'alterado', { atualizadoPor: { nome: 'Juliana' } }))
    abrir()
    await userEvent.click(publicar())
    expect(await screen.findByText('Juliana')).toBeInTheDocument()
    expect(screen.getByText(/alterou este fluxo agora/)).toBeInTheDocument()
    expect(publicar()).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: 'Manter o meu' }))
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1))
    expect(h.salvar.mock.calls[0]![0]).toMatchObject({ forcar: true, baseAtualizadoEm: BASE })
    await waitFor(() => expect(screen.queryByText(/alterou este fluxo agora/)).not.toBeInTheDocument())
  })

  it('autosave com 409 e "Recarregar": volta ao que está no servidor', async () => {
    h.salvar.mockRejectedValue(new ApiError(409, 'rascunho_alterado', 'alterado', { atualizadoPor: { nome: 'Juliana' } }))
    abrir()
    await userEvent.type(palavra(), 'oi')
    expect(await screen.findByText(/alterou este fluxo agora/, undefined, { timeout: 2000 })).toBeInTheDocument()

    recarregar.mockResolvedValue(
      automacao({
        atualizado_em: '2026-12-08T15:00:00.000001+00:00',
        reentrada: 'reiniciar',
        grafo: { ...grafo, nos: [{ ...grafo.nos[0]!, config: { tipo: 'mensagem_recebida', palavraChave: 'preço' } }, grafo.nos[1]!] },
      }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Recarregar' }))
    await waitFor(() => expect(palavra().value).toBe('preço'))
    expect(screen.getByText('Reiniciar')).toBeInTheDocument()
    expect(screen.queryByText(/alterou este fluxo agora/)).not.toBeInTheDocument()
  })

  it('sair com alteração que não salva pergunta antes', async () => {
    h.salvar.mockRejectedValue(new ApiError(400, 'invalido', 'Recusado'))
    const router = abrir()
    await userEvent.type(palavra(), 'oi')
    await userEvent.click(screen.getByRole('link', { name: 'Voltar para Automações' }))
    expect(await screen.findByText('Sair sem salvar?')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/automacoes/auto-1')
    await userEvent.click(screen.getByRole('button', { name: 'Sair sem salvar' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/automacoes'))
  })

  it('sair com alteração que salva: salva e sai sem perguntar', async () => {
    const router = abrir()
    await userEvent.type(palavra(), 'oi')
    await userEvent.click(screen.getByRole('link', { name: 'Voltar para Automações' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/automacoes'))
    expect(h.salvar).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Sair sem salvar?')).not.toBeInTheDocument()
  })

  it('Ctrl/Cmd+Z desfaz a última alteração do fluxo', async () => {
    abrir()
    await userEvent.type(palavra(), 'orçamento')
    expect(palavra().value).toBe('orçamento')
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(palavra().value).toBe(''))
  })

  it('5xx na saída e "Sair sem salvar": nada mais é enviado depois (nem a nova tentativa automática)', async () => {
    h.salvar.mockRejectedValue(new ApiError(503, 'indisponivel', 'Indisponível'))
    const router = abrir()
    await userEvent.type(palavra(), 'oi')
    await waitFor(() => expect(screen.getByText(/Tentar de novo/)).toBeInTheDocument(), { timeout: 2000 })
    await userEvent.click(screen.getByRole('link', { name: 'Voltar para Automações' }))
    const confirmar = await screen.findByRole('button', { name: 'Sair sem salvar' })
    const enviados = h.salvar.mock.calls.length
    await userEvent.click(confirmar)
    await waitFor(() => expect(router.state.location.pathname).toBe('/automacoes'))
    await new Promise((r) => setTimeout(r, 4500))
    expect(h.salvar).toHaveBeenCalledTimes(enviados)
  }, 15_000)

  it('publicar sem editar, com configs normalizadas pelo servidor, termina em "Salvo"', async () => {
    h.publicar.mockResolvedValue({
      atualizadoEm: '2026-12-08T13:59:00.000001+00:00',
      rascunho: {
        grafo: { ...grafo, nos: [grafo.nos[0]!, { ...grafo.nos[1]!, config: { tipo: 'texto', texto: 'Oi', soHorarioComercial: true } }] },
      },
    })
    abrir()
    await userEvent.click(publicar())
    await waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Versão 1 publicada'))
    expect(await screen.findByText(/Salvo às/)).toBeInTheDocument()
    await new Promise((r) => setTimeout(r, 1000))
    expect(h.salvar).not.toHaveBeenCalled()
    expect(screen.getByText(/Salvo às/)).toBeInTheDocument()
  })

  it('Voltar durante a publicação depois de editar: espera publicar e salva com a base da publicação', async () => {
    const pub = adiado<{ atualizadoEm: string; rascunho: { grafo: Grafo } }>()
    h.publicar.mockReturnValue(pub.promessa)
    const router = abrir()
    await userEvent.click(publicar())
    await waitFor(() => expect(h.publicar).toHaveBeenCalled())
    await userEvent.type(palavra(), 'oi')
    await userEvent.click(screen.getByRole('link', { name: 'Voltar para Automações' }))
    await new Promise((r) => setTimeout(r, 300))
    expect(h.salvar).not.toHaveBeenCalled()
    expect(router.state.location.pathname).toBe('/automacoes/auto-1')

    const PUBLICADO = '2026-12-08T13:59:00.000001+00:00'
    await act(async () => pub.resolver({ atualizadoEm: PUBLICADO, rascunho: { grafo } }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/automacoes'))
    expect(h.sucesso).toHaveBeenCalledWith('Versão 1 publicada')
    expect(h.salvar).toHaveBeenCalledTimes(1)
    expect(h.salvar.mock.calls[0]![0]).toMatchObject({ baseAtualizadoEm: PUBLICADO })
  })

  it('a normalização da publicação não vira um passo do desfazer', async () => {
    h.publicar.mockResolvedValue({
      atualizadoEm: '2026-12-08T13:59:00.000001+00:00',
      rascunho: {
        grafo: { ...grafo, nos: [grafo.nos[0]!, { ...grafo.nos[1]!, config: { tipo: 'texto', texto: 'Oi', soHorarioComercial: true } }] },
      },
    })
    abrir()
    await userEvent.type(palavra(), 'oi')
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1), { timeout: 2000 })
    await new Promise((r) => setTimeout(r, 700))
    await userEvent.click(publicar())
    await waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Versão 1 publicada'))
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    await waitFor(() => expect(palavra().value).toBe(''))
  })
})
