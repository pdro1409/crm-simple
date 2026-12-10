import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chave } from '@/lib/permissoes'
import { dicaResponsavel } from '../mensagens/dica-responsavel'
import { textoAtendentes } from '../funil/texto-atendentes'
import { SecaoAtendentePrincipal } from './SecaoAtendentePrincipal'

const membros = [
  { usuario_id: 'u-ana', nome: 'Ana', foto_path: null },
  { usuario_id: 'u-bia', nome: 'Bia', foto_path: null },
]

const h = vi.hoisted(() => ({
  patch: vi.fn(),
  permissoes: ['leads.ver', 'leads.editar'] as Chave[],
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/realtime', () => ({ useRealtime: vi.fn() }))
vi.mock('@/lib/fotos-leads', () => ({ useFotoMembro: () => null }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, patch: h.patch } }
})
vi.mock('../auth/sessao', () => ({
  useEuObrigatorio: () => ({ usuarioId: 'u-ana', nome: 'Ana', cargo: { acessoTotal: false }, permissoes: h.permissoes }),
  usePode: (chave: Chave) => h.permissoes.includes(chave),
}))
vi.mock('../config/hooks', () => ({
  useMembros: () => ({ data: membros }),
  useMapaMembros: () => new Map(membros.map((m) => [m.usuario_id, m])),
}))

function envolver(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
})

beforeEach(() => {
  h.patch.mockReset().mockResolvedValue({})
  h.permissoes = ['leads.ver', 'leads.editar']
})

describe('SecaoAtendentePrincipal (seletor na ficha)', () => {
  it('mostra o atendente atual e troca pelo PATCH /responsavel', async () => {
    envolver(<SecaoAtendentePrincipal leadId="l1" responsavelId="u-ana" />)
    const campo = screen.getByRole('combobox', { name: 'Atendente principal do lead' })
    expect(campo).toHaveTextContent('Ana (você)')
    await userEvent.click(campo)
    await userEvent.click(await screen.findByRole('option', { name: /Bia/ }))
    await waitFor(() => expect(h.patch).toHaveBeenCalledWith('/api/leads/l1/responsavel', { usuarioId: 'u-bia' }))
  })

  it('"Sem atendente principal" manda null', async () => {
    envolver(<SecaoAtendentePrincipal leadId="l1" responsavelId="u-bia" />)
    await userEvent.click(screen.getByRole('combobox', { name: 'Atendente principal do lead' }))
    await userEvent.click(await screen.findByRole('option', { name: /Sem atendente principal/ }))
    await waitFor(() => expect(h.patch).toHaveBeenCalledWith('/api/leads/l1/responsavel', { usuarioId: null }))
  })

  it('sem leads.editar: só leitura, sem seletor', () => {
    h.permissoes = ['leads.ver']
    envolver(<SecaoAtendentePrincipal leadId="l1" responsavelId={null} />)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByText('Sem atendente principal')).toBeInTheDocument()
  })
})

describe('dicaResponsavel (mini-avatar da lista)', () => {
  it('cita o atendente principal só quando é outra pessoa', () => {
    expect(dicaResponsavel('Bia', null)).toBe('Responsável: Bia')
    expect(dicaResponsavel('Bia', 'Ana')).toBe('Responsável: Bia · Atendente principal: Ana')
  })
})

describe('textoAtendentes (dica do card do funil)', () => {
  it('cita a conversa só quando está com outra pessoa', () => {
    expect(textoAtendentes('Ana', null)).toBe('Atendente principal: Ana')
    expect(textoAtendentes('Ana', 'Bia')).toBe('Atendente principal: Ana · Conversa com Bia')
    expect(textoAtendentes(null, null)).toBe('Sem atendente principal')
  })
})
