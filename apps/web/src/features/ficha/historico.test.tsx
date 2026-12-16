import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StickyNote } from 'lucide-react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BlocoHistorico } from './BlocoHistorico'
import { itensDeEventosAtendimento, itensDeMovimentos, mesclarHistorico, TIPOS_HISTORICO } from './historico'
import { Timeline, type ItemTimeline } from './Timeline'

const h = vi.hoisted(() => ({ movimentos: [] as unknown[], eventos: [] as unknown[] }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/fotos-leads', () => ({ useFotoMembro: () => null }))
vi.mock('../config/hooks', () => ({
  useMapaMembros: () => new Map([['u-ana', { usuario_id: 'u-ana', nome: 'Ana', foto_path: null }]]),
}))
vi.mock('../mensagens/hooks-lead', () => ({
  useMovimentos: () => ({ data: h.movimentos, isPending: false, isError: false }),
}))
vi.mock('../atendimento/hooks', () => ({
  useEventosLead: () => ({ data: h.eventos, isPending: false, isError: false }),
}))
vi.mock('../conexoes/hooks', () => ({
  useMapaConexoes: () => new Map([['cx1', { id: 'cx1', nome: 'Comercial' }]]),
}))

const membros = new Map([['u-ana', { usuario_id: 'u-ana', nome: 'Ana', foto_path: null }]])

const mov = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  tipo: 'movimento' as const,
  campo: null,
  motivo: 'manual' as const,
  para_etapa_nome: 'Proposta',
  de_etapa_nome: null,
  usuario_id: 'u-ana',
  criado_em: '2026-12-10T13:05:00',
  ...extra,
})

function envolver(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

beforeEach(() => {
  h.movimentos = []
  h.eventos = []
})

const evento = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  conversa_id: 'cv1',
  lead_id: 'l1',
  tipo: 'atendimento_finalizado' as const,
  usuario_id: 'u-ana',
  dados: { numero: 14803 },
  criado_em: '2026-12-11T09:00:00',
  conexao_id: 'cx1',
  ...extra,
})

describe('itensDeEventosAtendimento (mapeador puro)', () => {
  it('tipo "Atendimento" no filtro; textos dos avisos; troca de atendente diz a conexão', () => {
    expect(TIPOS_HISTORICO.map((t) => t.valor)).toContain('atendimento')
    const itens = itensDeEventosAtendimento(
      [
        evento('1'),
        evento('2', { tipo: 'atendente_alterado', dados: { responsavel_de: null, responsavel_para: 'u-ana' } }),
        evento('3', { tipo: 'atendimento_iniciado', usuario_id: null, dados: { numero: 1, motivo: 'migracao' } }),
        evento('4', { tipo: 'atendimento_finalizado', usuario_id: null }),
      ],
      membros,
      new Map([['cx1', { nome: 'Comercial' }]]),
    )
    expect(itens.map((i) => i.id)).toEqual(['atd:1', 'atd:2', 'atd:4'])
    expect(itens[0]).toMatchObject({ tipo: 'atendimento', autor: { nome: 'Ana' }, data: '2026-12-11T09:00:00' })
    expect(itens[2]!.autor.nome).toBe('Automação')
    envolver(<Timeline rotulo="Histórico do lead" itens={itens} />)
    const linhas = within(screen.getByRole('list', { name: 'Histórico do lead' })).getAllByRole('listitem')
    expect(linhas[0]).toHaveTextContent('Ana finalizou o atendimento #14803')
    expect(linhas[1]).toHaveTextContent('Atendente da conversa da conexão Comercial alterado para Ana')
    expect(within(linhas[1]!).getByText('Comercial')).toHaveClass('text-primaria-texto')
    expect(linhas[2]).toHaveTextContent('Automação finalizou o atendimento #14803')
  })

  it('BlocoHistorico mescla movimentos e eventos de atendimento por data', () => {
    h.movimentos = [mov('1')]
    h.eventos = [evento('9')]
    envolver(<BlocoHistorico leadId="l1" />)
    const linhas = within(screen.getByRole('list', { name: 'Histórico do lead' })).getAllByRole('listitem')
    expect(linhas[0]).toHaveTextContent('finalizou o atendimento #14803')
    expect(linhas[1]).toHaveTextContent('Movido para Proposta')
  })
})

describe('itensDeMovimentos (mapeador puro)', () => {
  it('tipo do filtro, autor e detalhes "De X para Y"', () => {
    const [a, b, c, d] = itensDeMovimentos(
      [
        mov('1', { de_etapa_nome: 'Novo' }),
        mov('2', { motivo: 'entrada', usuario_id: null }),
        mov('3', { tipo: 'dado_alterado', motivo: null, campo: 'email', usuario_id: 'u-saiu' }),
        mov('4', { tipo: 'anotacao_adicionada', motivo: null }),
      ],
      membros,
    )
    expect(a).toMatchObject({ id: 'mov:1', tipo: 'funil', autor: { nome: 'Ana' }, data: '2026-12-10T13:05:00' })
    expect(a!.detalhes).toBeTruthy()
    expect(b).toMatchObject({ tipo: 'funil', autor: { nome: 'Automático', membro: null } })
    expect(b!.detalhes).toBeUndefined()
    expect(c).toMatchObject({ tipo: 'dados', autor: { nome: 'Ex-atendente', membro: null } })
    expect(d).toMatchObject({ tipo: 'notas' })
  })

  it('movimento por automação tem o autor "Automação"', () => {
    const [a] = itensDeMovimentos([mov('1', { motivo: 'automacao', usuario_id: null })], membros)
    expect(a!.autor.nome).toBe('Automação')
  })
})

describe('mesclarHistorico', () => {
  it('junta fontes, o mais recente primeiro', () => {
    const item = (id: string, data: string): ItemTimeline => ({
      id,
      tipo: 'x',
      icone: StickyNote,
      texto: id,
      autor: { nome: 'Ana', membro: null },
      data,
    })
    const r = mesclarHistorico([item('a', '2026-12-10T10:00:00Z'), item('c', '2026-12-08T10:00:00Z')], [item('b', '2026-12-09T10:00:00Z')])
    expect(r.map((i) => i.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('Timeline', () => {
  it('cartão com texto, autor e data dd/MM/yyyy HH:mm; chevron abre os detalhes', async () => {
    envolver(<Timeline rotulo="Histórico do lead" itens={itensDeMovimentos([mov('1', { de_etapa_nome: 'Novo' })], membros)} />)
    const item = within(screen.getByRole('list', { name: 'Histórico do lead' })).getByRole('listitem')
    expect(item).toHaveTextContent('Movido para Proposta')
    expect(within(item).getByText('Proposta')).toHaveClass('text-primaria-texto')
    expect(within(item).getByText('Ana')).toBeInTheDocument()
    expect(within(item).getByText('10/12/2026 13:05')).toBeInTheDocument()
    expect(item).not.toHaveTextContent('De Novo')
    await userEvent.click(within(item).getByRole('button', { name: 'Ver detalhes' }))
    expect(item).toHaveTextContent('De Novo para Proposta')
    expect(within(item).getByRole('button', { name: 'Ocultar detalhes' })).toHaveAttribute('aria-expanded', 'true')
  })
})

describe('BlocoHistorico', () => {
  it('filtra por tipo pelo popover do funil', async () => {
    h.movimentos = [
      mov('1'),
      mov('2', { tipo: 'anotacao_adicionada', motivo: null, criado_em: '2026-12-10T12:00:00' }),
    ]
    envolver(<BlocoHistorico leadId="l1" />)
    const lista = () => screen.getByRole('list', { name: 'Histórico do lead' })
    expect(within(lista()).getAllByRole('listitem')).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Filtrar histórico' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Notas' }))
    expect(within(lista()).getAllByRole('listitem')).toHaveLength(1)
    expect(lista()).toHaveTextContent('Movido para Proposta')
    expect(screen.getByRole('button', { name: 'Filtrar histórico (filtro ativo)' })).toBeInTheDocument()
  })

  it('vazio: "Sem histórico ainda."', () => {
    envolver(<BlocoHistorico leadId="l1" />)
    expect(screen.getByText('Sem histórico ainda.')).toBeInTheDocument()
  })
})
