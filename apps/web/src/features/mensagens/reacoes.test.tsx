import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import type { MensagemReacao } from '@/lib/tipos'
import { Bolha } from './Bolha'
import type { MensagemVista } from './hooks-mensagens'

const h = vi.hoisted(() => ({
  post: vi.fn(),
  handlers: [] as { eventos?: string[]; f: (p: unknown) => void }[],
  linhas: [] as unknown[],
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({ abortSignal: async () => ({ data: h.linhas, error: null }) }) }) }),
  },
}))
vi.mock('@/lib/realtime', () => ({
  useRealtime: (_t: string, f: (p: unknown) => void, o: { eventos?: string[] }) => {
    h.handlers.push({ eventos: o.eventos, f })
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post } }
})
import { toast } from 'sonner'
import { agruparReacoes, aplicarReacao, removerReacao, useReacoes, useReagir } from './hooks-reacoes'

const r = (extra: Partial<MensagemReacao>): MensagemReacao => ({
  id: 'r1',
  conta_id: 'ct',
  conversa_id: 'cv1',
  mensagem_id: 'm1',
  autor: 'lead',
  usuario_id: null,
  emoji: '👍',
  criado_em: '2026-12-08T10:00:00Z',
  atualizado_em: '2026-12-08T10:00:00Z',
  ...extra,
})

describe('cache de reações', () => {
  it('uma por lado por mensagem: INSERT troca a do mesmo lado', () => {
    const l = [r({}), r({ id: 'r2', autor: 'usuario', emoji: '❤️' })]
    const nova = aplicarReacao(l, r({ id: 'r3', emoji: '😂' }))!
    expect(nova.map((x) => x.id).sort()).toEqual(['r2', 'r3'])
    const m = agruparReacoes(nova).get('m1')!
    expect(m.lead?.emoji).toBe('😂')
    expect(m.usuario?.emoji).toBe('❤️')
  })
  it('DELETE pelo id; id desconhecido é ignorado', () => {
    const l = [r({})]
    expect(removerReacao(l, 'r1')).toEqual([])
    expect(removerReacao(l, 'outro')).toBe(l)
  })
})

function comQuery() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return { qc, wrapper }
}

describe('useReacoes + useReagir', () => {
  beforeEach(() => {
    h.post.mockReset()
    h.handlers = []
    h.linhas = [r({ id: 'r-lead' })]
    vi.mocked(toast.error).mockClear()
  })

  function montar() {
    const { wrapper } = comQuery()
    return renderHook(() => ({ reacoes: useReacoes('cv1'), reagir: useReagir('cv1') }), { wrapper })
  }

  it('adiciona, troca e remove a reação do CRM', async () => {
    const { result } = montar()
    await waitFor(() => expect(result.current.reacoes.get('m1')?.lead?.emoji).toBe('👍'))

    h.post.mockResolvedValueOnce({ reacao: r({ id: 'r-crm', autor: 'usuario', emoji: '❤️', usuario_id: 'u1' }) })
    act(() => result.current.reagir.mutate({ mensagemId: 'm1', emoji: '❤️' }))
    await waitFor(() => expect(result.current.reacoes.get('m1')?.usuario?.emoji).toBe('❤️'))
    expect(h.post).toHaveBeenCalledWith('/api/mensagens/m1/reacao', { emoji: '❤️' })
    await waitFor(() => expect(result.current.reacoes.get('m1')?.usuario?.id).toBe('r-crm'))

    h.post.mockResolvedValueOnce({ reacao: r({ id: 'r-crm', autor: 'usuario', emoji: '😂', usuario_id: 'u1' }) })
    act(() => result.current.reagir.mutate({ mensagemId: 'm1', emoji: '😂' }))
    await waitFor(() => expect(result.current.reacoes.get('m1')?.usuario?.emoji).toBe('😂'))

    h.post.mockResolvedValueOnce({ reacao: null })
    act(() => result.current.reagir.mutate({ mensagemId: 'm1', emoji: '' }))
    await waitFor(() => expect(result.current.reacoes.get('m1')?.usuario).toBeUndefined())
    expect(h.post).toHaveBeenLastCalledWith('/api/mensagens/m1/reacao', { emoji: '' })
    expect(result.current.reacoes.get('m1')?.lead?.emoji).toBe('👍')
  })

  it('502 desfaz e avisa "Não foi possível reagir pelo WhatsApp."', async () => {
    const { result } = montar()
    await waitFor(() => expect(result.current.reacoes.size).toBe(1))
    h.post.mockRejectedValueOnce(new ApiError(502, 'provedor', 'Evolution falhou'))
    act(() => result.current.reagir.mutate({ mensagemId: 'm1', emoji: '👍' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Não foi possível reagir pelo WhatsApp.'))
    expect(result.current.reacoes.get('m1')?.usuario).toBeUndefined()
  })

  it('Realtime: INSERT do lead aparece e DELETE chega só com o id', async () => {
    const { result } = montar()
    await waitFor(() => expect(result.current.reacoes.size).toBe(1))
    const insertUpdate = h.handlers.find((x) => x.eventos?.includes('INSERT'))!
    const del = h.handlers.find((x) => x.eventos?.includes('DELETE'))!
    act(() => insertUpdate.f({ eventType: 'INSERT', new: r({ id: 'r9', mensagem_id: 'm2', emoji: '🙏' }) }))
    await waitFor(() => expect(result.current.reacoes.get('m2')?.lead?.emoji).toBe('🙏'))
    act(() => del.f({ eventType: 'DELETE', old: { id: 'r9' } }))
    await waitFor(() => expect(result.current.reacoes.get('m2')).toBeUndefined())
    act(() => del.f({ eventType: 'DELETE', old: { id: 'de-outra-conversa' } }))
    expect(result.current.reacoes.get('m1')?.lead?.emoji).toBe('👍')
  })
})

const msg = (extra: Partial<MensagemVista>): MensagemVista => ({
  id: 'm1',
  conta_id: 'x',
  conversa_id: 'cv1',
  direcao: 'entrada',
  origem: 'lead',
  tipo: 'texto',
  texto: 'Oi',
  midia_path: null,
  midia_mime: null,
  midia_nome: null,
  status: 'recebida',
  externo_id: 'ext1',
  enviado_por: null,
  erro: null,
  assinatura: null,
  responde_a_id: null,
  citacao_externo_id: null,
  citacao_previa: null,
  dados: null,
  apagada_em: null,
  editada_em: null,
  texto_anterior: null,
  transcricao: null,
  transcricao_status: null,
  criado_em: new Date(2026, 11, 8, 10, 30).toISOString(),
  tentado_em: new Date(2026, 11, 8, 10, 30).toISOString(),
  ...extra,
})

describe('reações na bolha', () => {
  it('reação rápida, chips do lead e do CRM, clicar na própria remove', async () => {
    const aoReagir = vi.fn()
    render(
      <Bolha
        mensagem={msg({})}
        aoReagir={aoReagir}
        reacoes={{ lead: r({ emoji: '😮' }), usuario: r({ id: 'r2', autor: 'usuario', emoji: '❤️' }) }}
      />,
    )
    expect(screen.getByRole('img', { name: 'Reação do lead: 😮' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sua reação: ❤️. Remover' }))
    expect(aoReagir).toHaveBeenLastCalledWith('')

    await userEvent.click(screen.getByRole('button', { name: 'Reagir' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Reagir com 👍' }))
    expect(aoReagir).toHaveBeenLastCalledWith('👍')

    await userEvent.click(screen.getByRole('button', { name: 'Reagir' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Reagir com ❤️' }))
    expect(aoReagir).toHaveBeenLastCalledWith('')
  })

  it('mensagem sem externo_id: reagir desabilitado', () => {
    render(<Bolha mensagem={msg({ externo_id: null, direcao: 'saida', origem: 'crm', status: 'pendente' })} aoReagir={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Reagir (aguardando confirmação do WhatsApp)' })).toBeDisabled()
  })
})
