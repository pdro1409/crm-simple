import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CabecalhoLead } from './CabecalhoLead'

const h = vi.hoisted(() => ({ podeEditar: true }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('../auth/sessao', () => ({ usePode: (chave: string) => chave === 'leads.editar' && h.podeEditar }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
import { toast } from 'sonner'

const lead: { id: string; nome: string | null; telefone: string; foto_path: string | null; criado_em: string } = {
  id: 'l1',
  nome: 'Ana Souza',
  telefone: '5511987654321',
  foto_path: null,
  criado_em: new Date(2026, 2, 5, 10, 0).toISOString(),
}

function renderizar(l = lead, extra: { linkLeads?: boolean; tags?: React.ReactNode } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CabecalhoLead lead={l} {...extra} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('CabecalhoLead', () => {
  beforeEach(() => {
    vi.mocked(toast.success).mockClear()
    vi.mocked(toast.error).mockClear()
    h.podeEditar = true
  })

  it('mostra nome, telefone formatado e "Lead desde"', () => {
    renderizar()
    expect(screen.getByText('Ana Souza')).toBeInTheDocument()
    expect(screen.getByText('(11) 98765-4321')).toBeInTheDocument()
    expect(screen.getByText('Lead desde 05/03/2026')).toBeInTheDocument()
  })

  it('lead sem nome mostra o telefone no lugar do nome', () => {
    renderizar({ ...lead, nome: null })
    expect(screen.getByRole('button', { name: 'Editar nome de (11) 98765-4321' })).toBeInTheDocument()
  })

  it('cargo sem leads.editar vê o nome, mas não o botão de editar', () => {
    h.podeEditar = false
    renderizar({ ...lead, nome: null })
    expect(screen.getAllByText('(11) 98765-4321').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: /Editar nome/ })).not.toBeInTheDocument()
  })

  it('copia o telefone e mostra o toast', async () => {
    const user = userEvent.setup()
    const escrever = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    renderizar()
    await user.click(screen.getByRole('button', { name: 'Copiar telefone' }))
    expect(escrever).toHaveBeenCalledWith('(11) 98765-4321')
    expect(toast.success).toHaveBeenCalledWith('Telefone copiado')
  })

  it('avisa quando não consegue copiar', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('negado'))
    renderizar()
    await user.click(screen.getByRole('button', { name: 'Copiar telefone' }))
    expect(toast.error).toHaveBeenCalledWith('Não foi possível copiar o telefone.')
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('só com linkLeads mostra o atalho para o lead na tela de Leads', () => {
    const { unmount } = renderizar()
    expect(screen.queryByRole('link', { name: 'Abrir lead na tela de Leads' })).not.toBeInTheDocument()
    unmount()
    renderizar(lead, { linkLeads: true, tags: <span>VIP</span> })
    expect(screen.getByRole('link', { name: 'Abrir lead na tela de Leads' })).toHaveAttribute('href', '/leads?lead=l1')
    expect(screen.getByText('VIP')).toBeInTheDocument()
  })
})
