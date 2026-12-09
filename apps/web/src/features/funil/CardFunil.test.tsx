import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DndContext } from '@dnd-kit/core'
import { MemoryRouter } from 'react-router'
import { Tooltip } from 'radix-ui'
import { describe, expect, it, vi } from 'vitest'
import { CardFunil, type AcoesCard } from './CardFunil'
import type { CardLead } from './hooks-quadro'

const card: CardLead = {
  id: 'l1',
  nome: 'Ana Souza',
  telefone: '5511987650001',
  etapa_id: 'e1',
  funil_id: 'f1',
  ultima_mensagem_em: null,
  lead_tags: [],
  conversas: [
    { id: 'cv1', conexao_id: 'cx1', previa: 'Oi', ultima_mensagem_em: null, responsavel_id: null },
  ],
}

function montar(acoes: Partial<AcoesCard>) {
  const completas: AcoesCard = {
    etapas: [],
    ganho: { id: 'e9', nome: 'Ganho', tipo: 'ganho', funil_id: 'f1', conta_id: 'ct', posicao: 9, criado_em: '' },
    perdido: null,
    aoMover: vi.fn(),
    podeMover: true,
    podeAbrir: true,
    ...acoes,
  }
  render(
    <MemoryRouter>
      <Tooltip.Provider>
      <DndContext>
        <CardFunil
          card={card}
          cor="#000"
          membros={new Map()}
          tags={new Map()}
          nomeConexao={() => undefined}
          fotoUrl={null}
          agora={new Date()}
          recente={false}
          acoes={completas}
        />
      </DndContext>
      </Tooltip.Provider>
    </MemoryRouter>,
  )
  return completas
}

describe('CardFunil por permissão', () => {
  it('com leads.excluir: "Excluir lead" no menu chama a ação', async () => {
    const aoExcluir = vi.fn()
    montar({ aoExcluir })
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Ana Souza' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Excluir lead' }))
    expect(aoExcluir).toHaveBeenCalledWith(card, 'Ana Souza')
  })

  it('sem leads.excluir nem funil.mover: menu só com "Abrir conversa"', async () => {
    montar({ podeMover: false })
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Ana Souza' }))
    expect(await screen.findByRole('menuitem', { name: 'Abrir conversa' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Mover para/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Excluir lead' })).not.toBeInTheDocument()
  })

  it('sem funil.mover o card não é arrastável', () => {
    montar({ podeMover: false })
    expect(screen.getByRole('article', { name: 'Ana Souza' }).parentElement).not.toHaveAttribute('aria-roledescription')
  })

  it('sem mensagens.ver não abre a conversa', () => {
    montar({ podeAbrir: false })
    expect(screen.getByRole('button', { name: 'Ana Souza não tem conversa visível' })).toBeDisabled()
  })
})
