import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { ConversaDetalhe } from './hooks-conversas'
import { PainelLead } from './PainelLead'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('../auth/sessao', () => ({
  useEuObrigatorio: () => ({ usuarioId: 'u-eu', cargo: { acessoTotal: true }, permissoes: [] }),
}))
vi.mock('../config/hooks', () => ({
  useMapaMembros: () => new Map([['u1', { usuario_id: 'u1', nome: 'Carla Atendente' }]]),
  useMembros: () => ({ data: [] }),
}))
vi.mock('../cargos/hooks', () => ({ useMapaCargosConta: () => new Map() }))
vi.mock('../permissoes/hooks', () => ({ useMapaPermissoes: () => new Map() }))
vi.mock('./hooks-lead', () => ({ useAcessoConexao: () => ({ data: [] }) }))
vi.mock('./hooks-conversas', () => ({
  useAssumir: () => ({ isPending: false, mutate: vi.fn() }),
  useTransferir: () => ({ isPending: false, mutate: vi.fn() }),
}))
// A ficha só desenha as linhas de atendimento "antes" (o atendente da conversa).
vi.mock('../ficha/FichaLead', () => ({
  FichaLead: ({ atendimento }: { atendimento?: { antes?: ReactNode } }) => <div>{atendimento?.antes}</div>,
}))

const conversa = (c: Partial<ConversaDetalhe>): ConversaDetalhe =>
  ({
    id: 'cv1',
    lead_id: 'l1',
    conexao_id: 'cx1',
    responsavel_id: null,
    situacao: 'aberta',
    lead: { id: 'l1', nome: 'Ana', telefone: '5511987650001', foto_path: null },
    ...c,
  }) as ConversaDetalhe

function montar(c: Partial<ConversaDetalhe>) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <PainelLead conversa={conversa(c)} variante="coluna" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('PainelLead · Atendente', () => {
  it('aberta sem responsável: aviso "Sem responsável", Assumir e Transferir', () => {
    montar({})
    expect(screen.getByText('Sem responsável')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Assumir' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Transferir' })).toBeInTheDocument()
  })

  it('em espera com responsável: nome e Transferir', () => {
    montar({ situacao: 'em_espera', responsavel_id: 'u1' })
    expect(screen.getByText('Carla Atendente')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Transferir' })).toBeInTheDocument()
  })

  it.each(['finalizada', 'arquivada'] as const)('%s: "—" com a dica de reabrir, sem Assumir, Transferir nem aviso', (situacao) => {
    montar({ situacao })
    const valor = screen.getByTestId('atendente-encerrada')
    expect(valor).toHaveTextContent('—')
    expect(valor).toHaveAttribute('title', 'Reabra a conversa para trocar o atendente')
    expect(screen.queryByText('Sem responsável')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Assumir' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Transferir' })).not.toBeInTheDocument()
  })
})
