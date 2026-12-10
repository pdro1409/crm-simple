import { render, screen } from '@testing-library/react'
import { Tooltip } from 'radix-ui'
import { describe, expect, it, vi } from 'vitest'
import type { Etapa } from '@/lib/tipos'
import { SEM_FILTROS } from './filtros-funil'
import { GraficoFunil } from './GraficoFunil'
import type { EtapaComCor } from './Quadro'

const h = vi.hoisted(() => ({ dados: undefined as Record<string, number> | undefined }))

vi.mock('./hooks-quadro', () => ({
  useContagensEtapas: () => ({ data: h.dados, isError: false, isPlaceholderData: false, isFetching: false, refetch: vi.fn() }),
  useSomaColuna: (etapaId: string) => ({ data: etapaId === 'a' ? 1500 : 0, isError: false }),
}))

const etapa = (id: string, nome: string): EtapaComCor =>
  ({ id, nome, posicao: 1, tipo: 'normal', cor: 'azul', corCss: 'var(--color-etapa-azul)' }) as Etapa & { corCss: string }

const etapas = [etapa('a', 'Novo'), etapa('b', 'Proposta'), etapa('c', 'Fechado')]

function montar(dados: Record<string, number> | undefined) {
  h.dados = dados
  const aoTotal = vi.fn()
  render(
    <Tooltip.Provider>
      <GraficoFunil etapas={etapas} filtros={SEM_FILTROS} aoTotal={aoTotal} aoLimparFiltros={vi.fn()} />
    </Tooltip.Provider>,
  )
  return aoTotal
}

describe('GraficoFunil', () => {
  it('uma barra por etapa com a contagem e a passagem entre elas', () => {
    const aoTotal = montar({ a: 40, b: 0, c: 3 })
    expect(screen.getByRole('img', { name: 'Novo: 40 negócios' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Proposta: 0 negócios' })).toBeInTheDocument()
    expect(screen.getByText('Passagem de Novo para Proposta:', { exact: false }).parentElement).toHaveTextContent('0%')
    // Proposta tem 0: a passagem para Fechado é "—".
    expect(screen.getByText('Passagem de Proposta para Fechado:', { exact: false }).parentElement).toHaveTextContent('—')
    expect(aoTotal).toHaveBeenLastCalledWith(43)
    expect(document.querySelector('[data-soma-etapa="a"]')?.textContent?.replace(/\s/g, ' ')).toBe('· R$ 1.500,00')
  })

  it('tudo zero sem filtro: funil vazio', () => {
    montar({ a: 0, b: 0, c: 0 })
    expect(screen.getByText('Nenhum negócio neste funil')).toBeInTheDocument()
  })

  it('carregando: esqueleto', () => {
    montar(undefined)
    expect(screen.getByRole('status', { name: 'Carregando gráfico' })).toBeInTheDocument()
  })
})
