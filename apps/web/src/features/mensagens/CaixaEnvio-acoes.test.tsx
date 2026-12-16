import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { IaCaixa } from '../ia/ia'
import { CaixaEnvio, type AutomacoesCaixa } from './CaixaEnvio'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

const iaFalsa = (): IaCaixa => ({
  configurada: true,
  usosMelhorar: 3,
  dicaVista: true,
  aoVerDica: vi.fn(),
  melhorar: vi.fn().mockResolvedValue('Olá!'),
})

const automacoesFalsas = (extra: Partial<AutomacoesCaixa> = {}): AutomacoesCaixa => ({
  lista: [
    { id: 'a1', nome: 'Boas-vindas' },
    { id: 'a2', nome: 'Pedir avaliação' },
  ],
  aoExecutar: vi.fn().mockResolvedValue(undefined),
  ...extra,
})

beforeEach(() => {
  vi.mocked(toast.success).mockClear()
  vi.mocked(toast.error).mockClear()
})

describe('CaixaEnvio: fileira de ações', () => {
  it('anexar, automação, agendar, IA e gravar à esquerda; enviar só com texto', async () => {
    render(
      <CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} aoAgendar={vi.fn()} ia={iaFalsa()} automacoes={automacoesFalsas()} />,
    )
    const grupo = screen.getByRole('group', { name: 'Ações da mensagem' })
    const nomes = within(grupo)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'))
    expect(nomes).toEqual(['Anexar arquivo', 'Executar automação', 'Agendar mensagem', 'Melhorar texto', 'Gravar áudio', 'Mais ações'])
    expect(screen.getByLabelText('Mensagem')).toHaveAttribute('placeholder', 'Mensagem…')
    expect(screen.queryByRole('button', { name: 'Enviar' })).toBeNull()
    await userEvent.type(screen.getByLabelText('Mensagem'), 'oi')
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeInTheDocument()
    // A seta de agendar colada no enviar saiu.
    expect(screen.queryByRole('button', { name: 'Mais opções de envio' })).toBeNull()
  })

  it('celular: automação, agendar e IA escondidos abaixo de md; o "⋯" só abaixo de md', () => {
    render(
      <CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} aoAgendar={vi.fn()} ia={iaFalsa()} automacoes={automacoesFalsas()} />,
    )
    expect(screen.getByRole('button', { name: 'Executar automação' })).toHaveClass('max-md:hidden')
    expect(screen.getByRole('button', { name: 'Agendar mensagem' })).toHaveClass('max-md:hidden')
    expect(screen.getByRole('button', { name: 'Melhorar texto' }).parentElement).toHaveClass('max-md:hidden')
    expect(screen.getByRole('button', { name: 'Anexar arquivo' })).not.toHaveClass('max-md:hidden')
    expect(screen.getByRole('button', { name: 'Gravar áudio' })).not.toHaveClass('max-md:hidden')
    expect(screen.getByRole('button', { name: 'Mais ações' })).toHaveClass('md:hidden')
  })

  it('sem automações, agendar nem IA: sem o "⋯"', () => {
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Mais ações' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Executar automação' })).toBeNull()
  })

  it('clique direito no enviar abre o agendamento', async () => {
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} aoAgendar={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Mensagem'), 'oi')
    await userEvent.pointer({ keys: '[MouseRight]', target: screen.getByRole('button', { name: 'Enviar' }) })
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })
})

describe('CaixaEnvio: executar automação', () => {
  it('lista as automações manuais e dispara a escolhida', async () => {
    const automacoes = automacoesFalsas()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} automacoes={automacoes} />)
    await userEvent.click(screen.getByRole('button', { name: 'Executar automação' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Pedir avaliação' }))
    await act(async () => {})
    expect(automacoes.aoExecutar).toHaveBeenCalledWith('a2')
    expect(toast.success).toHaveBeenCalledWith('Automação "Pedir avaliação" iniciada')
    expect(screen.queryByRole('button', { name: 'Boas-vindas' })).toBeNull()
  })

  it('erro no disparo: avisa com a mensagem da API', async () => {
    const automacoes = automacoesFalsas({ aoExecutar: vi.fn().mockRejectedValue(new Error('Esta automação não tem gatilho manual.')) })
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} automacoes={automacoes} />)
    await userEvent.click(screen.getByRole('button', { name: 'Executar automação' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Boas-vindas' }))
    await act(async () => {})
    expect(toast.error).toHaveBeenCalledWith('Esta automação não tem gatilho manual.')
  })

  it('sem automação manual: o aviso no lugar da lista', async () => {
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} automacoes={automacoesFalsas({ lista: [] })} />)
    await userEvent.click(screen.getByRole('button', { name: 'Executar automação' }))
    expect(await screen.findByText('Nenhuma automação publicada com gatilho manual.')).toBeInTheDocument()
  })
})

describe('CaixaEnvio: folha "Mais ações" do celular', () => {
  it('agendar, automações e IA rotulados; agendar abre o diálogo', async () => {
    render(
      <CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} aoAgendar={vi.fn()} ia={iaFalsa()} automacoes={automacoesFalsas()} />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações' }))
    const folha = await screen.findByRole('dialog', { name: 'Mais ações' })
    expect(within(folha).getByRole('button', { name: 'Agendar mensagem' })).toBeInTheDocument()
    expect(within(folha).getByRole('region', { name: 'Executar automação' })).toHaveTextContent('Boas-vindas')
    // IA sem texto: os modos ficam desabilitados, com o motivo.
    expect(within(folha).getByText('Escreva uma mensagem para melhorar')).toBeInTheDocument()
    expect(within(folha).getByRole('button', { name: /Corrigir/ })).toBeDisabled()
    await userEvent.click(within(folha).getByRole('button', { name: 'Agendar mensagem' }))
    expect(await screen.findByRole('dialog', { name: /Agendar/ })).toBeInTheDocument()
  })

  it('melhorar pela folha usa o texto digitado', async () => {
    const ia = iaFalsa()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} ia={ia} />)
    await userEvent.type(screen.getByLabelText('Mensagem'), 'ola')
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações' }))
    const folha = await screen.findByRole('dialog', { name: 'Mais ações' })
    await userEvent.click(within(folha).getByRole('button', { name: /Mais formal/ }))
    expect(ia.melhorar).toHaveBeenCalledWith('ola', 'formal')
  })

  it('executar automação pela folha', async () => {
    const automacoes = automacoesFalsas()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} automacoes={automacoes} />)
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações' }))
    const folha = await screen.findByRole('dialog', { name: 'Mais ações' })
    await userEvent.click(within(folha).getByRole('button', { name: 'Boas-vindas' }))
    await act(async () => {})
    expect(automacoes.aoExecutar).toHaveBeenCalledWith('a1')
  })
})

describe('CaixaEnvio: bloqueio', () => {
  it('vira uma faixa com o texto e a ação, sem campo', async () => {
    const desarquivar = vi.fn()
    render(
      <CaixaEnvio
        aoEnviarTexto={vi.fn()}
        aoEnviarArquivo={vi.fn()}
        bloqueio={{
          texto: 'Conversa arquivada',
          acao: (
            <button type="button" onClick={desarquivar}>
              Desarquivar
            </button>
          ),
        }}
      />,
    )
    expect(screen.getByTestId('caixa-bloqueada')).toHaveTextContent('Conversa arquivada')
    expect(screen.queryByLabelText('Mensagem')).toBeNull()
    expect(screen.queryByRole('group', { name: 'Ações da mensagem' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Desarquivar' }))
    expect(desarquivar).toHaveBeenCalled()
  })

  it('sem ação: só o texto', () => {
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} bloqueio={{ texto: 'Conversa arquivada' }} />)
    expect(screen.getByRole('status')).toHaveTextContent(/^Conversa arquivada$/)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
