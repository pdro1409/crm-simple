import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Tag } from '@/lib/tipos'
import type { LinhaLeadDados } from './hooks'
import { TabelaLeads, type MapasLeads } from './TabelaLeads'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const AGORA = new Date(2026, 11, 8, 15, 30)

const tags: Tag[] = ['VIP', 'Orçamento enviado', 'Retornar segunda', 'Indicação', 'Black Friday', 'Cliente antigo'].map(
  (nome, i) => ({ id: `t${i}`, nome, cor: 'azul' }) as Tag,
)

const mapas: MapasLeads = {
  tags: new Map(tags.map((t) => [t.id, t])),
  membros: new Map([['u1', { usuario_id: 'u1', nome: 'Carla Atendente' }]]),
  conexoes: new Map([
    ['c1', { id: 'c1', nome: 'Comercial' }],
    ['c2', { id: 'c2', nome: 'Suporte' }],
  ]),
}

const NOME_LONGO = 'Maria Aparecida dos Santos Oliveira de Albuquerque e Silva'

const leadCompleto: LinhaLeadDados = {
  id: 'l1',
  nome: NOME_LONGO,
  telefone: '5511987650001',
  ultima_mensagem_em: new Date(2026, 11, 8, 13, 54).toISOString(),
  criado_em: new Date(2026, 10, 2, 9, 0).toISOString(),
  lead_tags: tags.map((t) => ({ tag_id: t.id })),
  conversas: [
    { id: 'cv-antiga', conexao_id: 'c2', responsavel_id: 'u1', ultima_mensagem_em: new Date(2026, 10, 20).toISOString() },
    { id: 'cv-nova', conexao_id: 'c1', responsavel_id: null, ultima_mensagem_em: new Date(2026, 11, 8, 13, 54).toISOString() },
  ],
  totais: { ganho: 12500, em_aberto: 3000.5 },
}

const leadSemConversa: LinhaLeadDados = {
  id: 'l2',
  nome: null,
  telefone: '5521912340000',
  ultima_mensagem_em: null,
  criado_em: new Date(2026, 11, 8, 8, 0).toISOString(),
  lead_tags: [],
  conversas: [],
  totais: { ganho: 0, em_aberto: 0 },
}

const aoAbrir = vi.fn()

function renderizar(itens: LinhaLeadDados[], carregando = false, aoOrdenar?: (o: string) => void) {
  aoAbrir.mockReset()
  return render(
    <MemoryRouter initialEntries={['/leads']}>
      <TabelaLeads itens={itens} mapas={mapas} agora={AGORA} carregando={carregando} aoAbrir={aoAbrir} aoOrdenar={aoOrdenar} />
    </MemoryRouter>,
  )
}

describe('TabelaLeads', () => {
  it('mostra cabeçalho com as colunas', () => {
    renderizar([leadCompleto])
    const cols = screen.getAllByRole('columnheader').map((c) => c.textContent)
    expect(cols).toEqual([
      'Nome',
      'Telefone',
      'Ganho',
      'Em aberto',
      'Tags',
      'Responsável',
      'Conexão',
      'Última mensagem',
      'Cadastrado em',
    ])
  })

  it('linha com nome longo, 6 tags, sem responsável na conversa mais recente', () => {
    renderizar([leadCompleto])
    const linha = screen.getByRole('row', { name: `Abrir ficha de ${NOME_LONGO}` })
    const c = within(linha)
    expect(c.getByTitle(NOME_LONGO)).toHaveClass('truncate')
    expect(c.getByText('(11) 98765-0001')).toBeInTheDocument()
    expect(c.getByText(/R\$\s12\.500,00/)).toBeInTheDocument()
    expect(c.getByText(/R\$\s3\.000,50/)).toBeInTheDocument()
    expect(c.getByText('VIP')).toBeInTheDocument()
    expect(c.getByText('Orçamento enviado')).toBeInTheDocument()
    expect(c.queryByText('Retornar segunda')).not.toBeInTheDocument()
    expect(c.getByText('+4')).toBeInTheDocument()
    // Responsável e conexão vêm da conversa mais recente (cv-nova).
    expect(c.getByText('—')).toBeInTheDocument()
    expect(c.queryByText('Carla Atendente')).not.toBeInTheDocument()
    expect(c.getByText('Comercial')).toBeInTheDocument()
    expect(c.getByText('13:54')).toBeInTheDocument()
    expect(c.getByText('02/11/2026')).toBeInTheDocument()
  })

  it('clique abre a ficha do lead', async () => {
    renderizar([leadCompleto])
    await userEvent.click(screen.getByText('Comercial'))
    expect(aoAbrir).toHaveBeenCalledWith(leadCompleto.id)
  })

  it('Enter na linha focada abre a ficha', async () => {
    renderizar([leadCompleto])
    await userEvent.tab()
    expect(screen.getByRole('row', { name: `Abrir ficha de ${NOME_LONGO}` })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(aoAbrir).toHaveBeenCalledWith(leadCompleto.id)
  })

  it('lead sem nome mostra telefone; sem conversa também abre a ficha', async () => {
    renderizar([leadSemConversa])
    const linha = screen.getAllByRole('row')[1]!
    expect(linha).toHaveAttribute('tabindex', '0')
    expect(within(linha).getAllByText('(21) 91234-0000')).toHaveLength(2)
    // Sem negócio: Ganho e Em aberto vazios, além de responsável, conexão e última mensagem.
    expect(within(linha).getAllByText('—').length).toBeGreaterThanOrEqual(5)
    await userEvent.click(linha)
    expect(aoAbrir).toHaveBeenCalledWith(leadSemConversa.id)
  })

  it('carregando mostra 10 linhas de esqueleto com 9 colunas', () => {
    renderizar([], true)
    const linhas = screen.getAllByRole('row').slice(1)
    expect(linhas).toHaveLength(10)
    expect(within(linhas[0]!).getAllByRole('cell')).toHaveLength(9)
  })

  it('cabeçalhos Ganho e Em aberto ordenam', async () => {
    const aoOrdenar = vi.fn()
    renderizar([leadCompleto], false, aoOrdenar)
    await userEvent.click(screen.getByRole('button', { name: 'Ganho' }))
    expect(aoOrdenar).toHaveBeenCalledWith('ganho')
    await userEvent.click(screen.getByRole('button', { name: 'Em aberto' }))
    expect(aoOrdenar).toHaveBeenCalledWith('em_aberto')
  })
})
