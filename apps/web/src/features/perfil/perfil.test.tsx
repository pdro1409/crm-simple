import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { secaoInicial, secoesPermitidas } from '../config/secoes'
import { escolherAssinar, limparEscolhasAssinar, prefixoAssinatura, useAssinar, validarNomeAssinatura, type Perfil } from './hooks'

const h = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, get: h.get, patch: h.patch } }
})
vi.mock('../auth/sessao', () => ({
  useEuObrigatorio: () => ({ usuarioId: 'u1', contaId: 'ct', nome: 'Pedro', cargo: { id: 'cg', nome: 'Atendente', acessoTotal: false }, permissoes: [] }),
  useSessao: () => ({ sessao: { user: { email: 'pedro@example.test' } } }),
}))

import { EmpresaPagina, PerfilPagina } from './PerfilPagina'

const perfil = (extra: Partial<Perfil> = {}): Perfil => ({
  usuarioId: 'u1',
  contaId: 'ct',
  cargo: { id: 'cg', nome: 'Atendente', acessoTotal: false },
  nome: 'Pedro',
  nomeAssinatura: null,
  assinatura: 'Pedro',
  assinaturaPadrao: false,
  ...extra,
})

function comQuery(qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

beforeEach(() => {
  h.get.mockReset()
  h.patch.mockReset()
  limparEscolhasAssinar()
  localStorage.clear()
})

describe('validarNomeAssinatura', () => {
  it('aceita vazio e nomes comuns', () => {
    expect(validarNomeAssinatura('')).toBeNull()
    expect(validarNomeAssinatura('Pedro · Suporte')).toBeNull()
  })
  it('recusa asterisco, quebra de linha e mais de 60', () => {
    expect(validarNomeAssinatura('Pe*dro')).toMatch(/asterisco/)
    expect(validarNomeAssinatura('a\nb')).toMatch(/quebra/)
    expect(validarNomeAssinatura('x'.repeat(61))).toMatch(/60/)
  })
  it('prefixo como o WhatsApp recebe', () => {
    expect(prefixoAssinatura('Pedro · Suporte')).toBe('*Pedro · Suporte:*')
  })
})

describe('useAssinar', () => {
  it('sem perfil (carregando), `assinar` fica undefined e o estado é carregando', () => {
    h.get.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useAssinar(), { wrapper: comQuery() })
    expect(result.current).toMatchObject({ estado: 'carregando', ligado: false, nome: null, assinar: undefined })
  })

  it('perfil com erro: estado erro, `assinar` undefined e tentarDeNovo busca de novo', async () => {
    h.get.mockRejectedValueOnce(new Error('falhou'))
    const { result } = renderHook(() => useAssinar(), { wrapper: comQuery() })
    await waitFor(() => expect(result.current.estado).toBe('erro'))
    expect(result.current.assinar).toBeUndefined()
    h.get.mockResolvedValue(perfil({ assinaturaPadrao: true }))
    act(() => result.current.tentarDeNovo())
    await waitFor(() => expect(result.current.estado).toBe('pronto'))
    expect(result.current.assinar).toBe(true)
  })

  it('começa no padrão da conta', async () => {
    h.get.mockResolvedValue(perfil({ assinaturaPadrao: true, assinatura: 'Pedro · Suporte' }))
    const { result } = renderHook(() => useAssinar(), { wrapper: comQuery() })
    expect(result.current.ligado).toBe(false)
    await waitFor(() => expect(result.current.ligado).toBe(true))
    expect(result.current.nome).toBe('Pedro · Suporte')
  })

  it('a escolha do usuário vale até ele trocar de novo, em toda a tela', async () => {
    h.get.mockResolvedValue(perfil({ assinaturaPadrao: true }))
    const wrapper = comQuery()
    const a = renderHook(() => useAssinar(), { wrapper })
    const b = renderHook(() => useAssinar(), { wrapper })
    await waitFor(() => expect(a.result.current.ligado).toBe(true))
    act(() => a.result.current.alternar())
    expect(a.result.current.ligado).toBe(false)
    expect(b.result.current.ligado).toBe(false)
    act(() => b.result.current.alternar())
    expect(a.result.current.ligado).toBe(true)
  })

  it('a escolha é de cada usuário e some ao sair', async () => {
    h.get.mockResolvedValue(perfil({ usuarioId: 'u1', assinaturaPadrao: true }))
    const u1 = renderHook(() => useAssinar(), { wrapper: comQuery() })
    await waitFor(() => expect(u1.result.current.ligado).toBe(true))
    act(() => u1.result.current.alternar())
    expect(u1.result.current.ligado).toBe(false)
    u1.unmount()

    // Outro usuário entra no mesmo navegador (cache novo): vale o padrão da conta dele.
    h.get.mockResolvedValue(perfil({ usuarioId: 'u2', assinaturaPadrao: true }))
    const u2 = renderHook(() => useAssinar(), { wrapper: comQuery() })
    await waitFor(() => expect(u2.result.current.ligado).toBe(true))
    u2.unmount()

    // SIGNED_OUT zera: u1 volta e começa no padrão.
    act(() => escolherAssinar('u1', false))
    limparEscolhasAssinar()
    h.get.mockResolvedValue(perfil({ usuarioId: 'u1', assinaturaPadrao: true }))
    const deNovo = renderHook(() => useAssinar(), { wrapper: comQuery() })
    await waitFor(() => expect(deNovo.result.current.ligado).toBe(true))
  })
})

describe('Meu perfil', () => {
  it('mostra dados, valida e salva o nome da assinatura', async () => {
    h.get.mockResolvedValue(perfil())
    h.patch.mockResolvedValue(perfil({ nomeAssinatura: 'Pedro · Suporte', assinatura: 'Pedro · Suporte' }))
    const Wrapper = comQuery()
    render(<PerfilPagina />, { wrapper: Wrapper })
    expect(await screen.findByText('pedro@example.test')).toBeInTheDocument()
    expect(screen.getByText('Atendente')).toBeInTheDocument()

    const campo = screen.getByLabelText('Nome da assinatura')
    await userEvent.type(campo, 'Pedro*')
    expect(screen.getByRole('alert')).toHaveTextContent(/asterisco/)
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()

    await userEvent.clear(campo)
    await userEvent.type(campo, 'Pedro · Suporte')
    expect(screen.getByTestId('previa-assinatura')).toHaveTextContent('Pedro · Suporte:')
    expect(screen.getByText('*Pedro · Suporte:*')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(h.patch).toHaveBeenCalledWith('/api/eu/perfil', { nomeAssinatura: 'Pedro · Suporte' })
  })

  it('o toggle de som desliga e fica salvo', async () => {
    h.get.mockResolvedValue(perfil())
    render(<PerfilPagina />, { wrapper: comQuery() })
    const toggle = await screen.findByRole('switch', { name: 'Som de novas mensagens' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(localStorage.getItem('atendy:som-novas-mensagens:u1')).toBe('0')
  })
})

describe('Empresa', () => {
  it('liga a assinatura padrão pela API da conta', async () => {
    h.get.mockResolvedValue(perfil({ cargo: { id: 'ca', nome: 'Administrador', acessoTotal: true } }))
    h.patch.mockResolvedValue({ id: 'ct', nome: 'Loja', assinaturaPadrao: true })
    render(<EmpresaPagina />, { wrapper: comQuery() })
    const toggle = await screen.findByRole('switch', { name: 'Assinar mensagens por padrão' })
    await userEvent.click(toggle)
    expect(h.patch).toHaveBeenCalledWith('/api/conta', { assinaturaPadrao: true })
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'))
  })
})

describe('guarda de seções', () => {
  const atendente = { cargo: { acessoTotal: false }, permissoes: ['mensagens.ver' as const] }
  const admin = { cargo: { acessoTotal: true }, permissoes: [] }
  it('sem permissão de configuração vê só Meu perfil; admin vê tudo com Meu perfil primeiro', () => {
    expect(secoesPermitidas(atendente).map((s) => s.caminho)).toEqual(['perfil'])
    expect(secoesPermitidas(admin).map((s) => s.caminho)).toEqual(['perfil', 'conexoes', 'usuarios', 'cargos', 'funis', 'tags', 'horario', 'empresa'])
  })
  it('seção inicial: Conexões para o admin, Meu perfil para quem não tem outra', () => {
    expect(secaoInicial(admin)?.caminho).toBe('conexoes')
    expect(secaoInicial(atendente)?.caminho).toBe('perfil')
  })
})
