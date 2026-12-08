import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useParams } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Etapa, Funil, Tag } from '@/lib/tipos'
import type { LinhaLeadDados } from './hooks'
import { TabelaLeads, type MapasLeads } from './TabelaLeads'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const AGORA = new Date(2026, 11, 8, 15, 30)

const funil = { id: 'f1', nome: 'Vendas' } as Funil
const tags: Tag[] = ['VIP', 'Orçamento enviado', 'Retornar segunda', 'Indicação', 'Black Friday', 'Cliente antigo'].map(
  (nome, i) => ({ id: `t${i}`, nome, cor: 'azul' }) as Tag,
)

const mapas: MapasLeads = {
  etapas: new Map([['e1', { id: 'e1', nome: 'Proposta enviada', tipo: 'normal', funil } as Etapa & { funil: Funil }]]),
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
  funil_id: 'f1',
  etapa_id: 'e1',
  ultima_mensagem_em: new Date(2026, 11, 8, 13, 54).toISOString(),
  criado_em: new Date(2026, 10, 2, 9, 0).toISOString(),
  lead_tags: tags.map((t) => ({ tag_id: t.id })),
  conversas: [
    { id: 'cv-antiga', conexao_id: 'c2', responsavel_id: 'u1', ultima_mensagem_em: new Date(2026, 10, 20).toISOString() },
    { id: 'cv-nova', conexao_id: 'c1', responsavel_id: null, ultima_mensagem_em: new Date(2026, 11, 8, 13, 54).toISOString() },
  ],
}

const leadSemConversa: LinhaLeadDados = {
  id: 'l2',
  nome: null,
  telefone: '5521912340000',
  funil_id: 'f1',
  etapa_id: 'e1',
  ultima_mensagem_em: null,
  criado_em: new Date(2026, 11, 8, 8, 0).toISOString(),
  lead_tags: [],
  conversas: [],
}

function Conversa() {
  const { id } = useParams()
  return <p>conversa {id}</p>
}

function renderizar(itens: LinhaLeadDados[], carregando = false) {
  return render(
    <MemoryRouter initialEntries={['/leads']}>
      <Routes>
        <Route path="/leads" element={<TabelaLeads itens={itens} mapas={mapas} agora={AGORA} carregando={carregando} />} />
        <Route path="/mensagens/:id" element={<Conversa />} />
      </Routes>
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
      'Funil · Etapa',
      'Tags',
      'Responsável',
      'Conexão',
      'Última mensagem',
      'Cadastrado em',
    ])
  })

  it('linha com nome longo, 6 tags, sem responsável na conversa mais recente', () => {
    renderizar([leadCompleto])
    const linha = screen.getByRole('row', { name: `Abrir conversa de ${NOME_LONGO}` })
    const c = within(linha)
    expect(c.getByTitle(NOME_LONGO)).toHaveClass('truncate')
    expect(c.getByText('(11) 98765-0001')).toBeInTheDocument()
    expect(c.getByText('Proposta enviada')).toBeInTheDocument()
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

  it('clique abre a conversa mais recente', async () => {
    renderizar([leadCompleto])
    await userEvent.click(screen.getByText('Comercial'))
    expect(screen.getByText('conversa cv-nova')).toBeInTheDocument()
  })

  it('Enter na linha focada abre a conversa', async () => {
    renderizar([leadCompleto])
    await userEvent.tab()
    expect(screen.getByRole('row', { name: `Abrir conversa de ${NOME_LONGO}` })).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByText('conversa cv-nova')).toBeInTheDocument()
  })

  it('lead sem nome mostra telefone; sem conversa não navega nem recebe foco', async () => {
    renderizar([leadSemConversa])
    const linha = screen.getAllByRole('row')[1]!
    expect(linha).not.toHaveAttribute('tabindex')
    expect(within(linha).getAllByText('(21) 91234-0000')).toHaveLength(2)
    expect(within(linha).getAllByText('—').length).toBeGreaterThanOrEqual(3)
    await userEvent.click(linha)
    expect(screen.queryByText(/^conversa/)).not.toBeInTheDocument()
  })

  it('carregando mostra 10 linhas de esqueleto com 8 colunas', () => {
    renderizar([], true)
    const linhas = screen.getAllByRole('row').slice(1)
    expect(linhas).toHaveLength(10)
    expect(within(linhas[0]!).getAllByRole('cell')).toHaveLength(8)
  })
})
