import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { chipsAtivos, SEM_FILTROS, type ChipFiltro, type Intervalo, type OrdemQuadro } from './filtros-funil'
import { LinhaChips } from './LinhaChips'

const nomes = { membro: () => 'Lara', etapa: () => 'Proposta', tag: () => 'VIP', conexao: () => 'Vendas SP' }

function montar({
  ordem = 'contato_recente',
  intervalo = { tipo: 'tudo' },
  chips = [],
  comFiltro = false,
  visiveis = 12,
  total = 1284,
}: {
  ordem?: OrdemQuadro
  intervalo?: Intervalo
  chips?: ChipFiltro[]
  comFiltro?: boolean
  visiveis?: number | null
  total?: number | null
} = {}) {
  const props = {
    aoOrdem: vi.fn(),
    aoIntervalo: vi.fn(),
    aoRemover: vi.fn(),
    aoLimpar: vi.fn(),
  }
  render(
    <LinhaChips
      ordem={ordem}
      intervalo={intervalo}
      chips={chips}
      comFiltro={comFiltro}
      visiveis={visiveis}
      total={total}
      {...props}
    />,
  )
  return props
}

describe('LinhaChips', () => {
  it('sem filtro: só Ordenação e Intervalo, sem "Limpar" nem contagem', () => {
    montar()
    expect(screen.getByRole('button', { name: 'Ordenação: Contato mais recente' })).toHaveTextContent('OrdenaçãoContato mais recente')
    expect(screen.getByRole('button', { name: 'Intervalo: Todo o período' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Limpar' })).not.toBeInTheDocument()
    expect(screen.queryByText(/de 1\.284 leads/)).not.toBeInTheDocument()
  })

  it('um chip por filtro com ×, "Limpar" e "N de M leads"', async () => {
    const chips = chipsAtivos({ ...SEM_FILTROS, responsavel: 'u1', tagId: 't1' }, nomes)
    const p = montar({ chips, comFiltro: true })
    expect(screen.getByRole('list', { name: 'Filtros ativos' }).children).toHaveLength(2)
    expect(screen.getByText('12 de 1.284 negócios')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Remover filtro Responsável · Lara' }))
    expect(p.aoRemover).toHaveBeenCalledWith('responsavel')
    await userEvent.click(screen.getByRole('button', { name: 'Limpar' }))
    expect(p.aoLimpar).toHaveBeenCalled()
  })

  it('contagem carregando mostra reticências', () => {
    montar({ comFiltro: true, visiveis: null })
    expect(screen.getByText('… de 1.284 negócios')).toBeInTheDocument()
  })

  it('o chip de ordenação abre o menu e troca a ordem', async () => {
    const p = montar()
    await userEvent.click(screen.getByRole('button', { name: /^Ordenação/ }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Nome (A–Z)' }))
    expect(p.aoOrdem).toHaveBeenCalledWith('nome')
  })

  it('o chip de intervalo troca para um período pronto', async () => {
    const p = montar()
    await userEvent.click(screen.getByRole('button', { name: /^Intervalo/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Últimos 30 dias' }))
    expect(p.aoIntervalo).toHaveBeenCalledWith({ tipo: '30d' })
  })

  it('intervalo personalizado só aplica com as duas datas, e desinverte', async () => {
    const p = montar({ intervalo: { tipo: 'personalizado', de: '2026-02-01', ate: '2026-02-28' } })
    const chip = screen.getByRole('button', { name: 'Intervalo: 01/02/2026 a 28/02/2026' })
    await userEvent.click(chip)
    const de = await screen.findByLabelText('De')
    const ate = screen.getByLabelText('Até')
    expect(de).toHaveValue('2026-02-01')
    await userEvent.clear(ate)
    expect(screen.getByRole('button', { name: 'Aplicar' })).toBeDisabled()
    await userEvent.type(ate, '2026-01-10')
    await userEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    expect(p.aoIntervalo).toHaveBeenCalledWith({ tipo: 'personalizado', de: '2026-01-10', ate: '2026-02-01' })
  })
})
