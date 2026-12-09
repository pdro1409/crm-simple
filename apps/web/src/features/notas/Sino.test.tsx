import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { MencaoRecente } from './tipos'

const h = vi.hoisted(() => ({
  naoLidas: 0,
  recentes: { data: [] as MencaoRecente[], isPending: false, isError: false, refetch: () => {} },
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('../config/hooks', () => ({
  useMapaMembros: () =>
    new Map([
      ['u2', { usuario_id: 'u2', nome: 'Bruna Lima', foto_path: null }],
      ['u1', { usuario_id: 'u1', nome: 'Ana Souza', foto_path: null }],
    ]),
}))
vi.mock('./hooks', () => ({
  useTotalMencoesNaoLidas: () => h.naoLidas,
  useMencoesRecentes: () => h.recentes,
}))

import { SinoMencoes } from './Sino'

function Local() {
  return <span data-testid="url">{useLocation().pathname}</span>
}

function montar(variante: 'lateral' | 'inferior' = 'lateral') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MemoryRouter initialEntries={['/funil']}>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  <SinoMencoes variante={variante} />
                  <Local />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
}

const mencao = (extra: Partial<MencaoRecente> = {}): MencaoRecente => ({
  nota_id: 'n1',
  conversa_id: 'cv1',
  criado_em: new Date().toISOString(),
  lida_em: null,
  nota: { id: 'n1', autor_id: 'u2', texto: '@Ana Souza veja o orçamento', mencoes: ['u1'] },
  conversa: { id: 'cv1', lead: { nome: 'Maria Cliente', telefone: '5511987650001' } },
  ...extra,
})

beforeEach(() => {
  h.naoLidas = 0
  h.recentes = { data: [], isPending: false, isError: false, refetch: () => {} }
})

describe('SinoMencoes', () => {
  it('contador de não lidas no botão e no nome acessível', () => {
    h.naoLidas = 3
    montar()
    const sino = screen.getByRole('button', { name: 'Menções, 3 não lidas' })
    expect(within(sino).getByText('3')).toBeInTheDocument()
  })

  it('sem não lidas: só "Menções", sem contador', () => {
    montar()
    const sino = screen.getByRole('button', { name: 'Menções' })
    expect(sino.textContent).toBe('')
  })

  it('abre a lista: autor, "mencionou você em", lead, trecho; não lida em destaque; o item leva à conversa', async () => {
    h.naoLidas = 1
    h.recentes.data = [
      mencao(),
      mencao({ nota_id: 'n2', conversa_id: 'cv2', lida_em: '2026-12-08T10:00:00Z', nota: { id: 'n2', autor_id: null, texto: 'antiga', mencoes: [] }, conversa: { id: 'cv2', lead: { nome: null, telefone: '5511987650002' } } }),
    ]
    montar()
    await userEvent.click(screen.getByRole('button', { name: 'Menções, 1 não lida' }))
    const links = await screen.findAllByRole('link')
    expect(links).toHaveLength(2)
    expect(links[0]).toHaveTextContent('Bruna Lima mencionou você em Maria Cliente')
    expect(links[0]).toHaveTextContent('@Ana Souza veja o orçamento')
    expect(links[0]).toHaveAttribute('href', '/mensagens/cv1')
    expect(links[0]).toHaveAttribute('data-nao-lida')
    expect(within(links[0]!).getByRole('img', { name: 'Não lida' })).toBeInTheDocument()
    expect(links[1]).toHaveTextContent('Ex-membro mencionou você em (11) 98765-0002')
    expect(links[1]).not.toHaveAttribute('data-nao-lida')
    await userEvent.click(links[0]!)
    expect(screen.getByTestId('url')).toHaveTextContent('/mensagens/cv1')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('vazio: "Nenhuma menção ainda."', async () => {
    montar()
    await userEvent.click(screen.getByRole('button', { name: 'Menções' }))
    expect(await screen.findByText('Nenhuma menção ainda.')).toBeInTheDocument()
  })

  it('celular: item "Menções" na barra abre a folha com a lista', async () => {
    h.naoLidas = 2
    h.recentes.data = [mencao()]
    montar('inferior')
    await userEvent.click(screen.getByRole('button', { name: 'Menções, 2 não lidas' }))
    const folha = await screen.findByRole('dialog', { name: 'Menções' })
    expect(within(folha).getByRole('link')).toHaveAttribute('href', '/mensagens/cv1')
  })
})
