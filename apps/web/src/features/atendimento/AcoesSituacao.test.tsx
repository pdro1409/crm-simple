import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'

const h = vi.hoisted(() => ({
  post: vi.fn(),
  sucesso: vi.fn(),
  erro: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { post: h.post }, avisarErro: (e: Error) => h.erro(e.message) }
})
vi.mock('sonner', () => ({ toast: { success: h.sucesso, error: h.erro } }))

import { ApiError } from '@/lib/api'
import { AcoesSituacao } from './AcoesSituacao'
import { MENU_POR_SITUACAO } from './situacao'
import { DESFAZER_MS } from './hooks'

function envolver(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.post.mockReset()
  h.sucesso.mockReset()
  h.erro.mockReset()
})

describe('AcoesSituacao', () => {
  it('botão da situação: Finalizar, Retomar, Reabrir e Desarquivar', () => {
    const { rerender } = envolver(<AcoesSituacao conversaId="c1" situacao="aberta" numeroAtendimento={14803} podeAgir />)
    expect(screen.getByTestId('numero-atendimento')).toHaveTextContent('#14803')
    expect(screen.getByRole('button', { name: 'Finalizar' })).toHaveClass('border-primaria-traco')
    const qc = new QueryClient()
    const casos = [
      ['em_espera', 'Retomar'],
      ['finalizada', 'Reabrir'],
      ['arquivada', 'Desarquivar'],
    ] as const
    for (const [situacao, rotulo] of casos) {
      rerender(
        <QueryClientProvider client={qc}>
          <TooltipProvider>
            <AcoesSituacao conversaId="c1" situacao={situacao} podeAgir />
          </TooltipProvider>
        </QueryClientProvider>,
      )
      expect(screen.getByRole('button', { name: rotulo })).toBeInTheDocument()
    }
  })

  it('itens do ⋮ por situação; arquivada sem ⋮', async () => {
    expect(MENU_POR_SITUACAO).toEqual({
      aberta: ['espera', 'arquivar'],
      em_espera: ['finalizar', 'espera', 'arquivar'],
      finalizada: ['arquivar'],
      arquivada: [],
    })
    const { unmount } = envolver(<AcoesSituacao conversaId="c1" situacao="em_espera" podeAgir />)
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }))
    expect((await screen.findAllByRole('menuitem')).map((i) => i.textContent?.trim())).toEqual(['Finalizar', 'Em espera…', 'Arquivar'])
    unmount()
    envolver(<AcoesSituacao conversaId="c1" situacao="arquivada" podeAgir />)
    expect(screen.queryByRole('button', { name: 'Mais ações da conversa' })).not.toBeInTheDocument()
  })

  it('sem poder responder: só o #N', () => {
    envolver(<AcoesSituacao conversaId="c1" situacao="aberta" numeroAtendimento={9} podeAgir={false} />)
    expect(screen.getByTestId('numero-atendimento')).toHaveTextContent('#9')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('Finalizar: toast "Atendimento #N finalizado" com Desfazer por 5 s, que manda só o atendimento_id', async () => {
    h.post.mockResolvedValueOnce({ atendimento_id: 'a1', numero: 14803, responsavel_anterior: 'u1' })
    envolver(<AcoesSituacao conversaId="c1" situacao="aberta" podeAgir />)
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }))
    await waitFor(() => expect(h.sucesso).toHaveBeenCalled())
    expect(h.post).toHaveBeenCalledWith('/api/conversas/c1/finalizar')
    const [texto, opcoes] = h.sucesso.mock.calls[0]!
    expect(texto).toBe('Atendimento #14803 finalizado')
    expect(opcoes).toMatchObject({ duration: DESFAZER_MS, action: { label: 'Desfazer' } })
    expect(DESFAZER_MS).toBe(5000)

    h.post.mockResolvedValueOnce({ atendimento_id: 'a1', numero: 14803 })
    opcoes.action.onClick()
    await waitFor(() => expect(h.post).toHaveBeenLastCalledWith('/api/conversas/c1/desfazer-finalizacao', { atendimento_id: 'a1' }))
    await waitFor(() => expect(h.sucesso).toHaveBeenLastCalledWith('Atendimento #14803 reaberto'))
  })

  it('Desfazer depois do prazo: toast com a mensagem da API', async () => {
    h.post.mockResolvedValueOnce({ atendimento_id: 'a1', numero: 2, responsavel_anterior: null })
    envolver(<AcoesSituacao conversaId="c1" situacao="aberta" podeAgir />)
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }))
    await waitFor(() => expect(h.sucesso).toHaveBeenCalled())
    h.post.mockRejectedValueOnce(new ApiError(409, 'desfazer_expirado', 'Não dá mais para desfazer.'))
    h.sucesso.mock.calls[0]![1].action.onClick()
    await waitFor(() => expect(h.erro).toHaveBeenCalledWith('Não dá mais para desfazer.'))
  })

  it('Em espera…: abre os atalhos e manda o prazo (Sem prazo = null)', async () => {
    h.post.mockResolvedValue(null)
    envolver(<AcoesSituacao conversaId="c1" situacao="aberta" podeAgir />)
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Em espera…' }))
    const grupo = await screen.findByRole('group', { name: 'Colocar em espera' })
    expect(grupo).toHaveTextContent('Sem prazo')
    expect(grupo).toHaveTextContent('Daqui a 1 hora')
    expect(grupo).toHaveTextContent('Amanhã às 9h')
    expect(grupo).toHaveTextContent('Segunda às 9h')
    expect(grupo).toHaveTextContent('Escolher data…')
    await userEvent.click(screen.getByRole('button', { name: 'Sem prazo' }))
    await waitFor(() => expect(h.post).toHaveBeenCalledWith('/api/conversas/c1/espera', { ate: null }))
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Em espera…' }))
    await userEvent.click(await screen.findByRole('button', { name: /Amanhã às 9h/ }))
    await waitFor(() =>
      expect(h.post).toHaveBeenLastCalledWith('/api/conversas/c1/espera', { ate: expect.stringMatching(/T\d\d:00:00\.000Z$/) }),
    )
  })

  it('Arquivar pelo ⋮ e erro 409 com a mensagem da API', async () => {
    h.post.mockRejectedValueOnce(new ApiError(409, 'situacao_invalida', 'Reabra a conversa para trocar o atendente.'))
    envolver(<AcoesSituacao conversaId="c1" situacao="finalizada" podeAgir />)
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações da conversa' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Arquivar' }))
    await waitFor(() => expect(h.post).toHaveBeenCalledWith('/api/conversas/c1/arquivar'))
    await waitFor(() => expect(h.erro).toHaveBeenCalledWith('Reabra a conversa para trocar o atendente.'))
  })
})
