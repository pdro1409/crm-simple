import type { ReactElement } from 'react'
import { act, render as renderBase, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AVISO_SO_NOTA, CaixaEnvio, type NotaCaixa } from './CaixaEnvio'
import type { Respondendo } from './citacao'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))

/** O avatar da lista lê o cache de fotos. */
const render = (ui: ReactElement) => renderBase(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>)

const mencionaveis = [
  { usuario_id: 'u2', nome: 'Bruna Lima', foto_path: null },
  { usuario_id: 'u3', nome: 'Ângela Prado', foto_path: null },
  { usuario_id: 'u4', nome: 'Carlos Dias', foto_path: null },
]

function montar(nota: Partial<NotaCaixa> = {}) {
  const aoEnviarTexto = vi.fn()
  const aoEnviarNota = vi.fn()
  const aoMudarModo = vi.fn()
  render(
    <CaixaEnvio
      aoEnviarTexto={aoEnviarTexto}
      aoEnviarArquivo={vi.fn()}
      aoAgendar={vi.fn()}
      aoEnviarFigurinha={vi.fn()}
      nota={{ mencionaveis, aoEnviar: aoEnviarNota, aoMudarModo, ...nota }}
    />,
  )
  return { aoEnviarTexto, aoEnviarNota, aoMudarModo }
}

const botaoNota = () => screen.getByRole('button', { name: 'Nota interna' })

describe('CaixaEnvio: alternador Mensagem | Nota interna', () => {
  it('começa em "Mensagem"; sem a prop `nota` não há alternador', () => {
    montar()
    expect(screen.getByRole('button', { name: 'Mensagem' })).toHaveAttribute('aria-pressed', 'true')
    expect(botaoNota()).toHaveAttribute('aria-pressed', 'false')
  })

  it('sem `nota`: nada de alternador', () => {
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} />)
    expect(screen.queryByRole('group', { name: 'Tipo de envio' })).toBeNull()
  })

  it('modo nota: placeholder, só texto (sem anexo, "+", áudio, agendar) e fundo de nota', async () => {
    const { aoMudarModo } = montar()
    await userEvent.click(botaoNota())
    expect(aoMudarModo).toHaveBeenCalledWith(true)
    expect(botaoNota()).toHaveAttribute('aria-pressed', 'true')
    const campo = screen.getByLabelText('Texto da nota')
    expect(campo).toHaveAttribute('placeholder', 'Só a equipe vê — não vai para o cliente')
    expect(campo).toHaveFocus()
    // A fileira de ações sai inteira: anexar, automação, agendar, IA, gravar e o "⋯" do celular.
    expect(screen.queryByRole('group', { name: 'Ações da mensagem' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Anexar arquivo' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Gravar áudio' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Agendar mensagem' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mais ações' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Enviar nota' })).toBeDisabled()
    expect(screen.getByRole('group', { name: 'Tipo de envio' }).closest('.\\@container')).toHaveClass('bg-nota')
  })

  it('Enter envia para a nota, não para a mensagem; o texto da mensagem fica guardado', async () => {
    const { aoEnviarTexto, aoEnviarNota } = montar()
    await userEvent.type(screen.getByLabelText('Mensagem'), 'para o cliente')
    await userEvent.click(botaoNota())
    const campo = screen.getByLabelText('Texto da nota')
    expect(campo).toHaveValue('')
    await userEvent.type(campo, 'Cliente pediu desconto{Enter}')
    expect(aoEnviarNota).toHaveBeenCalledWith('Cliente pediu desconto', [])
    expect(aoEnviarTexto).not.toHaveBeenCalled()
    expect(campo).toHaveValue('')
    await userEvent.click(screen.getByRole('button', { name: 'Mensagem' }))
    expect(screen.getByLabelText('Mensagem')).toHaveValue('para o cliente')
  })

  it('falha no envio da nota: o texto volta', async () => {
    montar({ aoEnviar: vi.fn().mockRejectedValue(new Error('429')) })
    await userEvent.click(botaoNota())
    await userEvent.type(screen.getByLabelText('Texto da nota'), 'importante{Enter}')
    await act(async () => {})
    expect(screen.getByLabelText('Texto da nota')).toHaveValue('importante')
  })
})

describe('CaixaEnvio: cargo que só vê mensagens (soNota)', () => {
  it('abre direto no modo nota, sem "Mensagem", com o aviso e o placeholder da nota', () => {
    montar({ soNota: true })
    expect(screen.queryByRole('group', { name: 'Tipo de envio' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Mensagem' })).toBeNull()
    expect(screen.getByRole('note')).toHaveTextContent(AVISO_SO_NOTA)
    expect(AVISO_SO_NOTA).toBe('Seu cargo não envia mensagens ao cliente; você pode escrever notas internas.')
    expect(screen.queryByText('Seu cargo não permite responder.')).toBeNull()
    const campo = screen.getByLabelText('Texto da nota')
    expect(campo).toHaveAttribute('placeholder', 'Só a equipe vê — não vai para o cliente')
    expect(campo.closest('.\\@container')).toHaveClass('bg-nota')
    expect(screen.queryByRole('button', { name: 'Anexar arquivo' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Gravar áudio' })).toBeNull()
  })

  it('Enter envia a nota (com menção), nunca a mensagem', async () => {
    const { aoEnviarTexto, aoEnviarNota } = montar({ soNota: true })
    await userEvent.type(screen.getByLabelText('Texto da nota'), '@br{Enter}ligar amanhã{Enter}')
    expect(aoEnviarNota).toHaveBeenCalledWith('@Bruna Lima ligar amanhã', ['u2'])
    expect(aoEnviarTexto).not.toHaveBeenCalled()
  })
})

describe('CaixaEnvio: menções @', () => {
  async function abrirNota() {
    const r = montar()
    await userEvent.click(botaoNota())
    return { ...r, campo: screen.getByLabelText('Texto da nota') }
  }

  it('"@" abre a lista com foto e nome; o texto depois do "@" filtra sem acento', async () => {
    const { campo } = await abrirNota()
    await userEvent.type(campo, 'Oi @')
    const lista = screen.getByRole('listbox', { name: 'Mencionar' })
    const nomes = screen.getAllByRole('option').map((o) => o.querySelector('.truncate')?.textContent)
    expect(nomes).toEqual(['Ângela Prado', 'Bruna Lima', 'Carlos Dias'])
    expect(campo).toHaveAttribute('aria-controls', lista.id)
    await userEvent.type(campo, 'ange')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('option')).toHaveTextContent('Ângela Prado')
  })

  it('"@" colado em palavra (e-mail) não abre', async () => {
    const { campo } = await abrirNota()
    await userEvent.type(campo, 'ana@')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('teclado: ↓ ↑ mudam a ativa (aria-activedescendant), Enter escolhe e insere "@Nome "', async () => {
    const { campo, aoEnviarNota } = await abrirNota()
    await userEvent.type(campo, '@')
    const opcoes = screen.getAllByRole('option')
    expect(opcoes[0]).toHaveAttribute('aria-selected', 'true')
    expect(campo).toHaveAttribute('aria-activedescendant', opcoes[0]!.id)
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}')
    expect(screen.getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true')
    expect(campo).toHaveAttribute('aria-activedescendant', opcoes[1]!.id)
    await userEvent.keyboard('{Enter}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(campo).toHaveValue('@Bruna Lima ')
    expect(aoEnviarNota).not.toHaveBeenCalled()
    await userEvent.type(campo, 'veja isso{Enter}')
    expect(aoEnviarNota).toHaveBeenCalledWith('@Bruna Lima veja isso', ['u2'])
  })

  it('Tab também escolhe; clique escolhe', async () => {
    const { campo, aoEnviarNota } = await abrirNota()
    await userEvent.type(campo, '@car')
    await userEvent.keyboard('{Tab}')
    expect(campo).toHaveValue('@Carlos Dias ')
    await userEvent.type(campo, 'e @br')
    await userEvent.click(screen.getByRole('option', { name: /Bruna Lima/ }))
    expect(campo).toHaveValue('@Carlos Dias e @Bruna Lima ')
    await userEvent.keyboard('{Enter}')
    expect(aoEnviarNota).toHaveBeenCalledWith('@Carlos Dias e @Bruna Lima', ['u4', 'u2'])
  })

  it('Esc fecha a lista sem apagar; Enter depois envia o texto como está', async () => {
    const { campo, aoEnviarNota } = await abrirNota()
    await userEvent.type(campo, 'fala @br')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(campo).toHaveValue('fala @br')
    await userEvent.keyboard('{Enter}')
    expect(aoEnviarNota).toHaveBeenCalledWith('fala @br', [])
  })

  it('apagou o "@Nome" do texto: o id não vai', async () => {
    const { campo, aoEnviarNota } = await abrirNota()
    await userEvent.type(campo, '@br{Enter}')
    expect(campo).toHaveValue('@Bruna Lima ')
    await userEvent.clear(campo)
    await userEvent.type(campo, 'sem ninguém{Enter}')
    expect(aoEnviarNota).toHaveBeenCalledWith('sem ninguém', [])
  })

  it('no modo mensagem, "@" não abre lista', async () => {
    montar()
    await userEvent.type(screen.getByLabelText('Mensagem'), 'oi @')
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})

describe('CaixaEnvio: "Responder" com o modo nota ligado', () => {
  it('volta para "Mensagem", mostra a citação e guarda o texto da nota', async () => {
    const aoMudarModo = vi.fn()
    const caixa = (respondendo: Respondendo | null) => (
      <QueryClientProvider client={new QueryClient()}>
        <CaixaEnvio
          aoEnviarTexto={vi.fn()}
          aoEnviarArquivo={vi.fn()}
          respondendo={respondendo}
          aoCancelarResposta={vi.fn()}
          nota={{ mencionaveis, aoEnviar: vi.fn(), aoMudarModo }}
        />
      </QueryClientProvider>
    )
    const { rerender } = renderBase(caixa(null))
    await userEvent.click(botaoNota())
    await userEvent.type(screen.getByLabelText('Texto da nota'), 'rascunho da nota')
    expect(aoMudarModo).toHaveBeenLastCalledWith(true)

    rerender(caixa({ mensagemId: 'm1', nome: 'Maria', trecho: 'Tem desconto?', cor: '#000' }))
    expect(screen.getByRole('button', { name: 'Mensagem' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('group', { name: 'Respondendo a' })).toHaveTextContent('Tem desconto?')
    expect(screen.getByLabelText('Mensagem')).toHaveFocus()
    expect(aoMudarModo).toHaveBeenLastCalledWith(false)

    await userEvent.click(botaoNota())
    expect(screen.getByLabelText('Texto da nota')).toHaveValue('rascunho da nota')
  })
})
