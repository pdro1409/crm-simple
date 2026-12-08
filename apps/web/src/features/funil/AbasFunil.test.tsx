import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DndContext } from '@dnd-kit/core'
import { describe, expect, it, vi } from 'vitest'
import type { Etapa } from '@/lib/tipos'
import { AbasFunil } from './AbasFunil'
import type { FunilComEtapas } from './hooks-funis'
import type { CardLead } from './hooks-quadro'

const etapa = (id: string, funil: string): Etapa =>
  ({ id, nome: id, posicao: 1, tipo: 'normal', funil_id: funil, conta_id: 'ct', criado_em: '' }) as Etapa

const funis = [
  { id: 'f1', nome: 'Vendas', conta_id: 'ct', criado_em: '', etapas: [etapa('e1', 'f1')] },
  { id: 'f2', nome: 'Pós-venda e renovação de contratos corporativos de longo prazo', conta_id: 'ct', criado_em: '', etapas: [etapa('e2', 'f2')] },
  { id: 'f3', nome: 'Rascunho sem etapas', conta_id: 'ct', criado_em: '', etapas: [] },
] as FunilComEtapas[]

const card = { id: 'l1', etapa_id: 'e1', funil_id: 'f1' } as CardLead

function montar(arrastando: CardLead | null, aoEscolher = vi.fn()) {
  render(
    <DndContext>
      <AbasFunil funis={funis} ativoId="f1" contagens={{ f1: 1284, f2: 0 }} arrastando={arrastando} aoEscolher={aoEscolher} />
    </DndContext>,
  )
  return aoEscolher
}

describe('AbasFunil', () => {
  it('abas com contagem; a ativa marcada', async () => {
    const aoEscolher = montar(null)
    const abas = screen.getAllByRole('tab')
    expect(abas).toHaveLength(3)
    expect(abas[0]).toHaveAttribute('aria-selected', 'true')
    expect(abas[0]).toHaveTextContent('1284')
    expect(abas[2]).toHaveTextContent('–')
    await userEvent.click(abas[1]!)
    expect(aoEscolher).toHaveBeenCalledWith('f2')
  })

  it('sem arrasto, nenhuma aba é alvo', () => {
    montar(null)
    for (const aba of screen.getAllByRole('tab')) expect(aba).not.toHaveAttribute('data-alvo')
  })

  it('arrastando: só a aba de outro funil com etapas vira alvo', () => {
    montar(card)
    const [propria, outra, semEtapas] = screen.getAllByRole('tab')
    expect(propria).not.toHaveAttribute('data-alvo')
    expect(outra).toHaveAttribute('data-alvo', 'elegivel')
    expect(semEtapas).not.toHaveAttribute('data-alvo')
  })
})
