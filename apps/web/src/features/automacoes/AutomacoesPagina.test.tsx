import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AutomacoesPagina } from './AutomacoesPagina'
import { REFERENCIAS_VAZIAS } from './resumo'
import type { AutomacaoLista, GrupoAutomacao, StatusAutomacao } from './tipos'

const h = vi.hoisted(() => ({
  acessoTotal: true,
  permissoes: [] as string[],
  automacoes: [] as unknown[],
  grupos: [] as unknown[],
  erro: false,
  refetch: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('../auth/sessao', () => ({
  usePode: (chave: string) => h.acessoTotal || h.permissoes.includes(chave),
}))

/** Cargo sem acesso total, só com as chaves dadas. */
function cargo(...chaves: string[]) {
  h.acessoTotal = false
  h.permissoes = chaves
}
vi.mock('./hooks', () => {
  const mutacao = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false })
  const consulta = (dados: () => unknown) => ({
    data: h.erro ? undefined : dados(),
    isPending: false,
    isError: h.erro,
    refetch: h.refetch,
  })
  return {
    useAutomacoes: () => consulta(() => h.automacoes),
    useGruposAutomacao: () => consulta(() => h.grupos),
    useReferencias: () => REFERENCIAS_VAZIAS,
    useAutomacoesTempoReal: () => {},
    useCriarAutomacao: mutacao,
    useCriarGrupo: mutacao,
    useDuplicarAutomacao: mutacao,
    useExcluirAutomacao: mutacao,
    useExcluirGrupo: mutacao,
    useExportarAutomacoes: mutacao,
    useAnalisarImportacao: mutacao,
    useImportarAutomacoes: mutacao,
    useMoverParaGrupo: mutacao,
    usePausarAtivar: mutacao,
    useRenomearGrupo: mutacao,
  }
})

function auto(nome: string, grupo_id: string | null, status: StatusAutomacao, extra: Partial<AutomacaoLista> = {}) {
  return {
    id: nome,
    conta_id: 'ct',
    nome,
    grupo_id,
    status,
    precisa_revisao: false,
    versao_publicada_id: status === 'rascunho' ? null : 'v1',
    excluido_em: null,
    criado_em: '2026-12-08T10:00:00Z',
    atualizado_em: '2026-12-08T10:00:00Z',
    rascunho: {
      atualizado_em: '2026-12-08T16:54:00.000002+00:00',
      atualizado_por: 'u1',
      gatilho_tipo: 'manual',
      grafo: { nos: [{ id: 'gatilho', tipo: 'gatilho', config: { tipo: 'manual' } }], arestas: [] },
    },
    versao: status === 'rascunho' ? null : { numero: 1, publicado_em: '2026-12-08T16:54:00.000001+00:00' },
    ...extra,
  } as AutomacaoLista
}
const grupo = (id: string, nome: string) => ({ id, nome, conta_id: 'ct', criado_em: '2026-12-08T10:00:00Z' }) as GrupoAutomacao

function abrir() {
  const qc = new QueryClient()
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <MemoryRouter>
          <AutomacoesPagina />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  h.acessoTotal = true
  h.permissoes = []
  h.erro = false
  h.refetch.mockReset()
  h.grupos = [grupo('g1', 'Boas-vindas'), grupo('g2', 'Implantes')]
  h.automacoes = [
    auto('Lembrete de orçamento', 'g1', 'ativa'),
    auto('Rascunho novo', 'g1', 'rascunho'),
    auto('Campanha de Natal', null, 'pausada', { precisa_revisao: true }),
  ]
})

describe('AutomacoesPagina', () => {
  it('admin: seções por grupo, grupo vazio, "Sem grupo" por último e selos da linha', () => {
    abrir()
    expect(screen.getByText('3 automações')).toBeInTheDocument()
    const titulos = screen.getAllByRole('button', { expanded: true }).map((b) => b.textContent)
    expect(titulos).toEqual(['Boas-vindas2', 'Implantes0', 'Sem grupo1'])
    expect(screen.getByText('Nenhuma automação neste grupo')).toBeInTheDocument()
    const ativa = screen.getByText('Lembrete de orçamento').closest('li')!
    expect(within(ativa).getByText('Ativa')).toBeInTheDocument()
    expect(within(ativa).getByText('Alterações não publicadas')).toBeInTheDocument()
    expect(within(ativa).getByText('Disparo manual')).toBeInTheDocument()
    const pausada = screen.getByText('Campanha de Natal').closest('li')!
    expect(within(pausada).getByText('Precisa de revisão')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ações de Campanha de Natal' })).toBeInTheDocument()
  })

  it('recolher um grupo esconde os fluxos e fica guardado', async () => {
    abrir()
    await userEvent.click(screen.getByRole('button', { name: /Boas-vindas/, expanded: true }))
    expect(screen.queryByText('Lembrete de orçamento')).not.toBeInTheDocument()
    expect(localStorage.getItem('atendy:automacoes:grupos-recolhidos')).toBe('["g1"]')
  })

  it('busca sem resultado mostra "Limpar filtros"', async () => {
    abrir()
    await userEvent.type(screen.getByPlaceholderText('Buscar pelo nome'), 'xyz')
    expect(screen.getByText('Nenhuma automação encontrada')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    expect(screen.getByText('Lembrete de orçamento')).toBeInTheDocument()
  })

  it('só automacoes.ver: vê tudo, mas sem menus, sem "Nova automação" e sem link para o editor', () => {
    cargo('automacoes.ver')
    abrir()
    expect(screen.getByText('3 automações')).toBeInTheDocument()
    expect(screen.getByText('Rascunho novo')).toBeInTheDocument()
    expect(screen.getByText('Nenhuma automação neste grupo')).toBeInTheDocument()
    expect(within(screen.getByText('Campanha de Natal').closest('li')!).getByText('Precisa de revisão')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Status' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Ações d/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nova automação' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Lembrete/ })).not.toBeInTheDocument()
  })

  it('automacoes.editar: menus, "Nova automação" e link para o editor', () => {
    cargo('automacoes.ver', 'automacoes.editar')
    abrir()
    expect(screen.getByRole('button', { name: 'Nova automação' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ações de Campanha de Natal' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ações do grupo Boas-vindas' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Lembrete/ })).toHaveAttribute('href', '/automacoes/Lembrete de orçamento')
  })

  it('sem automacoes.ver (a RLS só deixa as ativas): só ativas, sem grupos vazios, sem menus e sem link', () => {
    cargo('mensagens.ver')
    abrir()
    expect(screen.getByText('Lembrete de orçamento')).toBeInTheDocument()
    expect(screen.queryByText('Rascunho novo')).not.toBeInTheDocument()
    expect(screen.queryByText('Campanha de Natal')).not.toBeInTheDocument()
    expect(screen.queryByText('Implantes')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Ações de/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nova automação' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Lembrete/ })).not.toBeInTheDocument()
  })

  it('vazio de primeira vez: quem edita pode criar; só ver não tem o botão', () => {
    h.automacoes = []
    h.grupos = []
    abrir()
    expect(screen.getByText('Nenhuma automação ainda')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Nova automação' })).toHaveLength(2)
  })

  it('vazio de primeira vez só com automacoes.ver', () => {
    cargo('automacoes.ver')
    h.automacoes = []
    h.grupos = []
    abrir()
    expect(screen.getByText('Nenhuma automação ainda')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nova automação' })).not.toBeInTheDocument()
  })

  it('sem automacoes.ver e sem fluxo ativo', () => {
    cargo('mensagens.ver')
    h.automacoes = [auto('Rascunho novo', 'g1', 'rascunho')]
    abrir()
    expect(screen.getByText('Nenhuma automação ativa')).toBeInTheDocument()
  })

  it('erro de leitura com Tentar de novo', async () => {
    h.erro = true
    abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(h.refetch).toHaveBeenCalled()
  })
})
