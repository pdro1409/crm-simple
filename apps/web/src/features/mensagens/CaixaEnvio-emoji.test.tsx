import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { CaixaEnvio } from './CaixaEnvio'

// O seletor real busca os dados do Emojibase na rede: aqui ele vira um botão que escolhe "😀".
vi.mock('../emoji/SeletorEmoji', () => ({
  SeletorEmoji: ({ aoEscolher, aoFecharFocar }: { aoEscolher: (e: string) => void; aoFecharFocar?: () => void }) => (
    <button
      type="button"
      aria-label="Inserir emoji"
      onClick={() => {
        aoEscolher('😀')
        aoFecharFocar?.()
      }}
    />
  ),
}))

describe('CaixaEnvio: emoji', () => {
  it('insere o emoji na posição do cursor e devolve o foco ao textarea', async () => {
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} />)
    const campo = screen.getByLabelText<HTMLTextAreaElement>('Mensagem')
    await userEvent.type(campo, 'Oi tudo')
    campo.setSelectionRange(2, 2)
    await userEvent.click(screen.getByRole('button', { name: 'Inserir emoji' }))
    expect(campo).toHaveValue('Oi😀 tudo')
    expect(campo).toHaveFocus()
    expect(campo.selectionStart).toBe(4)
    expect(campo.selectionEnd).toBe(4)
  })

  it('substitui o texto selecionado', async () => {
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} />)
    const campo = screen.getByLabelText<HTMLTextAreaElement>('Mensagem')
    await userEvent.type(campo, 'Oi XX')
    campo.setSelectionRange(3, 5)
    await userEvent.click(screen.getByRole('button', { name: 'Inserir emoji' }))
    expect(campo).toHaveValue('Oi 😀')
  })

  it('emoji conta como texto: aparece o botão Enviar', async () => {
    const aoEnviarTexto = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={aoEnviarTexto} aoEnviarArquivo={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Inserir emoji' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    expect(aoEnviarTexto).toHaveBeenCalledWith('😀')
  })
})
