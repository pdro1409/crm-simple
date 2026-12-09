import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CaixaEnvio } from './CaixaEnvio'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
import { toast } from 'sonner'

class FakeRecorder {
  static isTypeSupported = (m: string) => m === 'audio/webm;codecs=opus'
  /** Atrasa o `onstop` (como no navegador), para simular o clique duplo enquanto finaliza. */
  static atrasarStop = false
  state = 'inactive'
  mimeType: string
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  constructor(_s: unknown, o?: { mimeType?: string }) {
    this.mimeType = o?.mimeType ?? ''
  }
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    const fim = () => {
      this.ondataavailable?.({ data: new Blob(['x'], { type: this.mimeType }) })
      this.onstop?.()
    }
    if (FakeRecorder.atrasarStop) setTimeout(fim, 20)
    else fim()
  }
}

beforeEach(() => {
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
  })
  vi.mocked(toast.error).mockClear()
  FakeRecorder.atrasarStop = false
})

describe('CaixaEnvio', () => {
  it('se o envio devolve promessa rejeitada, o texto volta para a caixa', async () => {
    const aoEnviarTexto = vi.fn().mockRejectedValue(new Error('409'))
    render(<CaixaEnvio aoEnviarTexto={aoEnviarTexto} aoEnviarArquivo={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Mensagem'), 'Texto importante{Enter}')
    expect(aoEnviarTexto).toHaveBeenCalledWith('Texto importante')
    await screen.findByDisplayValue('Texto importante')
  })

  it('promessa resolvida: a caixa fica limpa', async () => {
    const aoEnviarTexto = vi.fn().mockResolvedValue('ok')
    render(<CaixaEnvio aoEnviarTexto={aoEnviarTexto} aoEnviarArquivo={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Mensagem'), 'Oi{Enter}')
    await act(async () => {})
    expect(screen.getByLabelText('Mensagem')).toHaveValue('')
  })

  it('Enter envia e limpa; Shift+Enter quebra linha', async () => {
    const aoEnviarTexto = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={aoEnviarTexto} aoEnviarArquivo={vi.fn()} />)
    const campo = screen.getByLabelText('Mensagem')
    await userEvent.type(campo, 'Olá{Shift>}{Enter}{/Shift}tudo bem?')
    expect(aoEnviarTexto).not.toHaveBeenCalled()
    expect(campo).toHaveValue('Olá\ntudo bem?')
    await userEvent.keyboard('{Enter}')
    expect(aoEnviarTexto).toHaveBeenCalledWith('Olá\ntudo bem?')
    expect(campo).toHaveValue('')
  })

  it('não envia texto vazio', async () => {
    const aoEnviarTexto = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={aoEnviarTexto} aoEnviarArquivo={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Mensagem'), '   {Enter}')
    expect(aoEnviarTexto).not.toHaveBeenCalled()
  })

  it('anexo fica pendente com legenda; imagem vai como imagem, outros como documento', async () => {
    const aoEnviarArquivo = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={aoEnviarArquivo} />)
    const input = screen.getByTestId('input-arquivo')
    const img = new File(['x'], 'foto.png', { type: 'image/png' })
    fireEvent.change(input, { target: { files: [img] } })
    expect(aoEnviarArquivo).not.toHaveBeenCalled()
    expect(screen.getByText('foto.png')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Legenda'), 'Olha *isso*{Enter}')
    expect(aoEnviarArquivo).toHaveBeenLastCalledWith(img, 'imagem', 'Olha *isso*')
    expect(screen.queryByText('foto.png')).not.toBeInTheDocument()

    const pdf = new File(['x'], 'proposta.pdf', { type: 'application/pdf' })
    fireEvent.change(input, { target: { files: [pdf] } })
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    expect(aoEnviarArquivo).toHaveBeenLastCalledWith(pdf, 'documento', undefined)
  })

  it('legenda com anexo: até 1024 caracteres, com contador; acima disso não envia', async () => {
    const aoEnviarArquivo = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={aoEnviarArquivo} />)
    // Texto longo digitado antes de anexar (a caixa de texto aceita mais).
    fireEvent.change(screen.getByLabelText('Mensagem'), { target: { value: 'a'.repeat(1100) } })
    fireEvent.change(screen.getByTestId('input-arquivo'), { target: { files: [new File(['x'], 'f.png', { type: 'image/png' })] } })

    const legenda = screen.getByLabelText('Legenda')
    expect(legenda).toHaveAttribute('maxLength', '1024')
    expect(legenda).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('Legenda acima do limite · 1100/1024')
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeDisabled()
    fireEvent.keyDown(legenda, { key: 'Enter' })
    expect(aoEnviarArquivo).not.toHaveBeenCalled()

    fireEvent.change(legenda, { target: { value: 'a'.repeat(1024) } })
    expect(screen.getByRole('status')).toHaveTextContent('1024/1024')
    expect(screen.getByRole('status')).not.toHaveTextContent('acima')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    expect(aoEnviarArquivo).toHaveBeenCalledWith(expect.any(File), 'imagem', 'a'.repeat(1024))
  })

  it('sem anexo, a caixa não tem o limite da legenda nem contador', async () => {
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Mensagem'), { target: { value: 'a'.repeat(1100) } })
    expect(screen.getByLabelText('Mensagem')).not.toHaveAttribute('maxLength')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar' })).toBeEnabled()
  })

  it('remover o anexo volta à caixa de texto', async () => {
    const aoEnviarArquivo = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={aoEnviarArquivo} />)
    fireEvent.change(screen.getByTestId('input-arquivo'), { target: { files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })] } })
    await userEvent.click(screen.getByRole('button', { name: 'Remover anexo' }))
    expect(screen.getByLabelText('Mensagem')).toBeInTheDocument()
    expect(aoEnviarArquivo).not.toHaveBeenCalled()
  })

  it('grava áudio e envia com tipo audio', async () => {
    const aoEnviarArquivo = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={aoEnviarArquivo} />)
    await userEvent.click(screen.getByRole('button', { name: 'Gravar áudio' }))
    expect(await screen.findByText('Gravando')).toBeInTheDocument()
    expect(screen.getByText('0:00')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar áudio' }))
    expect(aoEnviarArquivo).toHaveBeenCalledTimes(1)
    const [arquivo, tipo] = aoEnviarArquivo.mock.calls[0]!
    expect(tipo).toBe('audio')
    expect((arquivo as File).type).toBe('audio/webm;codecs=opus')
    expect(screen.getByRole('button', { name: 'Gravar áudio' })).toBeInTheDocument()
  })

  it('clique duplo em enviar áudio envia uma vez só', async () => {
    FakeRecorder.atrasarStop = true
    const aoEnviarArquivo = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={aoEnviarArquivo} />)
    await userEvent.click(screen.getByRole('button', { name: 'Gravar áudio' }))
    const enviar = await screen.findByRole('button', { name: 'Enviar áudio' })
    fireEvent.click(enviar)
    fireEvent.click(enviar)
    await screen.findByRole('button', { name: 'Gravar áudio' })
    expect(aoEnviarArquivo).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('cancelar gravação não envia', async () => {
    const aoEnviarArquivo = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={aoEnviarArquivo} />)
    await userEvent.click(screen.getByRole('button', { name: 'Gravar áudio' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar gravação' }))
    expect(aoEnviarArquivo).not.toHaveBeenCalled()
  })

  it('recusa do microfone mostra mensagem', async () => {
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(new DOMException('x', 'NotAllowedError'))
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} />)
    await act(async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Gravar áudio' }))
    })
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Permissão do microfone negada/))
    expect(screen.queryByText('Gravando')).not.toBeInTheDocument()
  })
})
