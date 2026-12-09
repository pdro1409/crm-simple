import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ApiError } from '@/lib/api'
import { NovaConversa } from './Chat'
import type { CacheMensagens } from './reconciliar-mensagens'

const h = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post, get: h.get } }
})
import { toast } from 'sonner'

function Local() {
  return <span data-testid="url">{useLocation().pathname}</span>
}

function abrir(status: 'conectado' | 'desconectado' = 'conectado') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
      <MemoryRouter initialEntries={['/mensagens/cv-atual']}>
        <Routes>
          <Route
            path="/mensagens/:id"
            element={
              <>
                <NovaConversa
                  leadId="l1"
                  conexaoId="c2"
                  conexao={{ nome: 'Suporte', numero: '5511999990002', status }}
                />
                <Local />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return qc
}

const mensagensDe = (qc: QueryClient, conversaId: string) =>
  qc.getQueryData<CacheMensagens>(['mensagens', conversaId])?.pages.flatMap((p) => p.itens) ?? []

beforeEach(() => {
  h.post.mockReset()
  h.get.mockReset().mockResolvedValue({ usuarioId: 'u1', contaId: 'ct', cargo: { id: 'cg', nome: 'Atendente', acessoTotal: false }, nome: 'Ana', nomeAssinatura: null, assinatura: 'Ana', assinaturaPadrao: false })
  vi.mocked(toast.error).mockClear()
})

describe('Nova conversa por outro número', () => {
  it('mostra a faixa, o aviso de risco e o número', () => {
    abrir()
    expect(screen.getByText('A primeira mensagem inicia a conversa por este número.')).toBeInTheDocument()
    expect(screen.getByText('Mensagens iniciadas pelo CRM aumentam o risco de bloqueio do número.')).toBeInTheDocument()
    expect(screen.getByText(/Nova conversa por Suporte · \(11\) 99999-0002/)).toBeInTheDocument()
  })

  it('a primeira mensagem cria a conversa, envia nela e abre a conversa criada', async () => {
    h.post.mockImplementation(async (caminho: string) =>
      caminho === '/api/leads/l1/conversas' ? { conversaId: 'cv-nova', criada: true } : { id: 'm1' },
    )
    abrir()
    await userEvent.type(screen.getByLabelText('Mensagem'), 'Olá!')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => expect(screen.getByTestId('url')).toHaveTextContent('/mensagens/cv-nova'))
    expect(h.post.mock.calls).toEqual([
      ['/api/leads/l1/conversas', { conexaoId: 'c2' }],
      ['/api/conversas/cv-nova/mensagens', { texto: 'Olá!', assinar: false }],
    ])
  })

  it('se a conversa não pode ser criada (409), o texto volta para a caixa, aparece o toast e fica na mesma tela', async () => {
    h.post.mockRejectedValueOnce(new ApiError(409, 'conversa_de_outro', 'Este lead já conversa por este número com outra pessoa.'))
    abrir()
    await userEvent.type(screen.getByLabelText('Mensagem'), 'Oi, tudo bem?')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Este lead já conversa por este número com outra pessoa.'))
    await waitFor(() => expect(screen.getByLabelText('Mensagem')).toHaveValue('Oi, tudo bem?'))
    expect(h.post).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('url')).toHaveTextContent('/mensagens/cv-atual')
  })

  it('erro qualquer na criação também devolve o texto', async () => {
    h.post.mockRejectedValueOnce(new Error('Falha de rede'))
    abrir()
    await userEvent.type(screen.getByLabelText('Mensagem'), 'Olá')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Falha de rede'))
    await waitFor(() => expect(screen.getByLabelText('Mensagem')).toHaveValue('Olá'))
  })

  it('se a mensagem falha depois de criar, abre a conversa com a mensagem como falha e "Tentar de novo"', async () => {
    h.post
      .mockResolvedValueOnce({ conversaId: 'cv-nova', criada: true })
      .mockRejectedValueOnce(new ApiError(502, 'evolution_erro', 'A Evolution respondeu 500.'))
    const qc = abrir()
    await userEvent.type(screen.getByLabelText('Mensagem'), 'Oi')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => expect(screen.getByTestId('url')).toHaveTextContent('/mensagens/cv-nova'))
    await waitFor(() => expect(mensagensDe(qc, 'cv-nova')[0]?.status).toBe('falhou'))
    const [bolha] = mensagensDe(qc, 'cv-nova')
    expect(bolha).toMatchObject({ texto: 'Oi', direcao: 'saida', local: { erro: 'A Evolution respondeu 500.' } })

    // "Tentar de novo" reenvia o mesmo texto na conversa nova.
    h.post.mockResolvedValueOnce({ id: 'm1' })
    bolha!.local!.reenviar!()
    await waitFor(() => expect(h.post).toHaveBeenLastCalledWith('/api/conversas/cv-nova/mensagens', { texto: 'Oi', assinar: false }))
    expect(mensagensDe(qc, 'cv-nova').filter((m) => m.status === 'falhou')).toHaveLength(0)
  })

  it('número desconectado: a caixa de envio fica desabilitada', () => {
    abrir('desconectado')
    expect(screen.getByLabelText('Mensagem')).toBeDisabled()
    expect(screen.getByLabelText('Mensagem')).toHaveAttribute('placeholder', 'O número está desconectado')
  })

  it('perfil carregando: o botão de assinar fica desabilitado e o envio não manda `assinar` (padrão da conta)', async () => {
    h.get.mockReset().mockReturnValue(new Promise(() => {}))
    h.post.mockImplementation(async (caminho: string) =>
      caminho === '/api/leads/l1/conversas' ? { conversaId: 'cv-nova', criada: true } : { id: 'm1' },
    )
    abrir()
    const botao = screen.getByRole('button', { name: 'Carregando perfil…' })
    expect(botao).toHaveAttribute('aria-disabled', 'true')
    expect(botao).not.toHaveAttribute('aria-pressed')
    await userEvent.type(screen.getByLabelText('Mensagem'), 'Olá!')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(2))
    expect(h.post.mock.calls[1]).toEqual(['/api/conversas/cv-nova/mensagens', { texto: 'Olá!' }])
  })

  it('perfil com erro: a dica avisa, o botão tenta de novo e o envio não manda `assinar`', async () => {
    h.get.mockReset().mockRejectedValue(new Error('falhou'))
    h.post.mockImplementation(async (caminho: string) =>
      caminho === '/api/leads/l1/conversas' ? { conversaId: 'cv-nova', criada: true } : { id: 'm1' },
    )
    abrir()
    const botao = await screen.findByRole('button', { name: 'Não foi possível carregar o perfil. Tentar de novo' })
    expect(botao).not.toHaveAttribute('aria-disabled')
    expect(h.get).toHaveBeenCalledTimes(1)
    await userEvent.click(botao)
    await waitFor(() => expect(h.get).toHaveBeenCalledTimes(2))

    await userEvent.type(screen.getByLabelText('Mensagem'), 'Oi')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(2))
    expect(h.post.mock.calls[1]).toEqual(['/api/conversas/cv-nova/mensagens', { texto: 'Oi' }])

    // A nova tentativa deu certo: volta o botão normal.
    h.get.mockResolvedValue({ usuarioId: 'u1', contaId: 'ct', cargo: { id: 'cg', nome: 'Atendente', acessoTotal: false }, nome: 'Ana', nomeAssinatura: null, assinatura: 'Ana', assinaturaPadrao: true })
    await userEvent.click(screen.getByRole('button', { name: 'Não foi possível carregar o perfil. Tentar de novo' }))
    expect(await screen.findByRole('button', { name: 'Assinar como Ana' })).toHaveAttribute('aria-pressed', 'true')
  })
})
