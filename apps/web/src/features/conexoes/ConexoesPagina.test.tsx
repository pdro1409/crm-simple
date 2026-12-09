import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Conexao } from '@/lib/tipos'
import { ConexoesPagina } from './ConexoesPagina'

type Payload = { eventType: 'INSERT' | 'UPDATE' | 'DELETE'; new: unknown; old: unknown }

const h = vi.hoisted(() => ({
  lista: [] as unknown[],
  post: vi.fn(),
  patch: vi.fn(),
  get: vi.fn(),
  sucesso: vi.fn(),
  realtime: null as ((p: Payload) => void) | null,
}))

vi.mock('@/lib/supabase', () => {
  const consulta = (dados: () => unknown) => {
    const p = Promise.resolve().then(() => ({ data: dados(), error: null }))
    return Object.assign(p, { order: () => p })
  }
  return {
    supabase: {
      from: (t: string) => ({
        select: () =>
          consulta(() => (t === 'conexoes' ? h.lista : t === 'funis' ? [{ id: 'f1', nome: 'Atendimento', etapas: [] }] : [])),
      }),
    },
  }
})
vi.mock('@/lib/realtime', () => ({
  useRealtime: (_t: string, cb: (p: Payload) => void) => {
    h.realtime = cb
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: h.sucesso } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post, patch: h.patch, get: h.get } }
})

const base: Conexao = {
  id: 'cx1',
  conta_id: 'ct',
  criado_em: '2026-12-08T12:00:00Z',
  evolution_url: 'https://evo.example.test',
  funil_entrada_id: 'f1',
  instancia: 'comercial',
  nome: 'Comercial',
  numero: null,
  status: 'aguardando_qr',
  status_atualizado_em: null,
  token_final4: 'test',
}

function montar(inicial: Conexao[] = []) {
  h.lista = inicial
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <ConexoesPagina />
    </QueryClientProvider>,
  )
}

async function criar() {
  // Sem conexões, a ação fica no estado vazio (o botão do cabeçalho some quando a lista carrega).
  await screen.findByText('Nenhuma conexão')
  await userEvent.click(screen.getByRole('button', { name: 'Nova conexão' }))
  await userEvent.type(await screen.findByLabelText('Nome'), 'Comercial')
  await userEvent.type(screen.getByLabelText('URL da Evolution'), 'https://evo.example.test')
  await userEvent.type(screen.getByLabelText('Instância'), 'comercial')
  await userEvent.type(screen.getByLabelText('Token da instância'), 'token-de-teste')
  await userEvent.click(screen.getByRole('button', { name: 'Salvar e testar' }))
}

const dialogQr = () => screen.queryByRole('dialog', { name: 'Conectar Comercial' })

beforeEach(() => {
  h.post.mockReset()
  h.patch.mockReset()
  h.get.mockReset()
  h.sucesso.mockReset()
  h.realtime = null
  h.get.mockResolvedValue({ qrBase64: 'iVBORw0KGgo=' })
})

describe('QR ao criar conexão', () => {
  it('abre o QR sozinho quando a conexão criada não está conectada', async () => {
    h.post.mockImplementation(async () => {
      h.lista = [base]
      return base
    })
    montar()
    await criar()
    expect(await screen.findByRole('dialog', { name: 'Conectar Comercial' })).toBeInTheDocument()
    expect(await screen.findByAltText('QR code para conectar o WhatsApp')).toBeInTheDocument()
    expect(h.get).toHaveBeenCalledWith('/api/conexoes/cx1/qr', expect.anything())
  })

  it('não abre o QR quando a conexão já volta conectada', async () => {
    const conectada = { ...base, status: 'conectado' as const }
    h.post.mockImplementation(async () => {
      h.lista = [conectada]
      return conectada
    })
    montar()
    await criar()
    await waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Conexão criada'))
    expect(dialogQr()).not.toBeInTheDocument()
    expect(h.get).not.toHaveBeenCalled()
  })

  it('fecha o QR e avisa quando o Realtime diz que conectou', async () => {
    h.post.mockImplementation(async () => {
      h.lista = [base]
      return base
    })
    montar()
    await criar()
    expect(await screen.findByRole('dialog', { name: 'Conectar Comercial' })).toBeInTheDocument()
    // A lista precisa ter recarregado com a conexão nova antes do evento.
    expect(await screen.findByRole('heading', { name: 'Comercial', hidden: true })).toBeInTheDocument()

    act(() => h.realtime?.({ eventType: 'UPDATE', new: { ...base, status: 'conectado' }, old: {} }))

    await waitFor(() => expect(dialogQr()).not.toBeInTheDocument())
    expect(h.sucesso).toHaveBeenCalledWith('WhatsApp conectado')
  })
})

describe('QR ao editar conexão', () => {
  it('abre o QR depois de salvar se a conexão não está conectada', async () => {
    const desconectada = { ...base, status: 'desconectado' as const }
    h.patch.mockResolvedValue({ ...desconectada, nome: 'Comercial' })
    montar([{ ...desconectada, nome: 'Comercial' }])
    await userEvent.click(await screen.findByRole('button', { name: 'Ações de Comercial' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Editar' }))
    await userEvent.clear(screen.getByLabelText('Instância'))
    await userEvent.type(screen.getByLabelText('Instância'), 'vendas')
    await userEvent.type(screen.getByLabelText('Token da instância'), 'token-de-teste')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('dialog', { name: 'Conectar Comercial' })).toBeInTheDocument()
  })
})
