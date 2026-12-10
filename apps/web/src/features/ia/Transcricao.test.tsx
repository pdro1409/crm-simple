import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Transcricao } from './Transcricao'
import { chaveDicaIa, gravarDicaVista, lerDicaVista } from './ia'

const agora = () => new Date().toISOString()

describe('Transcricao', () => {
  it("'pendente' há mais de 5 minutos aparece como erro", () => {
    const antiga = new Date(Date.now() - 6 * 60_000).toISOString()
    render(<Transcricao m={{ transcricao: null, transcricao_status: 'pendente', criado_em: antiga }} />)
    expect(screen.getByText('Não foi possível transcrever o áudio.')).toBeInTheDocument()
    expect(screen.queryByText('Transcrevendo…')).not.toBeInTheDocument()
  })

  it('sem status: nada aparece', () => {
    const { container } = render(<Transcricao m={{ transcricao: null, transcricao_status: null, criado_em: agora() }} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('pronta: rótulo "Transcrição" e o texto', () => {
    render(<Transcricao m={{ transcricao: 'quero saber o preço', transcricao_status: 'pronta', criado_em: agora() }} />)
    expect(screen.getByText('Transcrição')).toBeInTheDocument()
    expect(screen.getByText('quero saber o preço')).toBeInTheDocument()
  })

  it('carregando, erro, limite e sem fala', () => {
    const { rerender } = render(<Transcricao m={{ transcricao: null, transcricao_status: 'pendente', criado_em: agora() }} />)
    expect(screen.getByRole('status')).toHaveTextContent('Transcrevendo…')
    rerender(<Transcricao m={{ transcricao: null, transcricao_status: 'erro', criado_em: agora() }} />)
    expect(screen.getByText('Não foi possível transcrever o áudio.')).toBeInTheDocument()
    rerender(<Transcricao m={{ transcricao: null, transcricao_status: 'limite', criado_em: agora() }} />)
    expect(screen.getByText(/limite diário de transcrições atingido/)).toBeInTheDocument()
    rerender(<Transcricao m={{ transcricao: '', transcricao_status: 'pronta', criado_em: agora() }} />)
    expect(screen.getByText('Sem fala reconhecida.')).toBeInTheDocument()
  })

  it('transcrição longa: "Ver tudo" expande', async () => {
    render(<Transcricao m={{ transcricao: 'palavra '.repeat(60), transcricao_status: 'pronta', criado_em: agora() }} />)
    const botao = screen.getByRole('button', { name: 'Ver tudo' })
    await userEvent.click(botao)
    expect(botao).toHaveAttribute('aria-expanded', 'true')
    expect(botao).toHaveTextContent('Ver menos')
  })
})

describe('dica vista por usuário', () => {
  it('guarda por usuário no localStorage', () => {
    localStorage.removeItem(chaveDicaIa('u1'))
    expect(lerDicaVista('u1')).toBe(false)
    gravarDicaVista('u1')
    expect(lerDicaVista('u1')).toBe(true)
    expect(lerDicaVista('u2')).toBe(false)
  })
})
