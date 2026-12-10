import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CaixaEnvio } from '../mensagens/CaixaEnvio'
import type { IaCaixa } from './ia'

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
import { toast } from 'sonner'

/** IA simulada (nada de chamada real): o teste decide o que `melhorar` e `sugerir` devolvem. */
function iaFalsa(extra: Partial<IaCaixa> = {}): IaCaixa {
  return {
    configurada: true,
    usosMelhorar: 3,
    dicaVista: true,
    aoVerDica: vi.fn(),
    melhorar: vi.fn().mockResolvedValue('Olá, *Maria*! Tudo bem?'),
    sugerir: vi.fn().mockResolvedValue(['Temos sim!', 'Um momento, vou verificar.', 'Qual modelo te interessa?']),
    ...extra,
  }
}

function montar(ia: IaCaixa, aoEnviarTexto = vi.fn()) {
  render(<CaixaEnvio aoEnviarTexto={aoEnviarTexto} aoEnviarArquivo={vi.fn()} ia={ia} />)
  return { campo: screen.getByLabelText('Mensagem'), aoEnviarTexto }
}

async function escolherModo(rotulo: RegExp) {
  await userEvent.click(screen.getByRole('button', { name: 'Melhorar texto' }))
  await userEvent.click(await screen.findByRole('menuitem', { name: rotulo }))
}

beforeEach(() => {
  vi.mocked(toast.error).mockClear()
})

describe('Melhorar texto (✨)', () => {
  it('mostra a prévia e só troca o texto em "Usar"', async () => {
    const ia = iaFalsa()
    const { campo } = montar(ia)
    await userEvent.type(campo, 'ola maria tudo bem')
    await escolherModo(/^Mais simpático/)

    expect(ia.melhorar).toHaveBeenCalledWith('ola maria tudo bem', 'simpatico')
    const previa = await screen.findByRole('region', { name: 'Prévia do texto melhorado' })
    expect(within(previa).getByText(/Mais simpático/)).toBeInTheDocument()
    // Formatação do WhatsApp na prévia.
    expect(await within(previa).findByText('Maria', { selector: 'strong' })).toBeInTheDocument()
    expect(campo).toHaveValue('ola maria tudo bem')

    await userEvent.click(within(previa).getByRole('button', { name: 'Usar' }))
    expect(campo).toHaveValue('Olá, *Maria*! Tudo bem?')
    expect(screen.queryByRole('region', { name: 'Prévia do texto melhorado' })).not.toBeInTheDocument()
  })

  it('com a prévia carregando ou aberta, o campo trava (nada digitado se perde no "Usar")', async () => {
    let resolver!: (t: string) => void
    const ia = iaFalsa({ melhorar: vi.fn(() => new Promise<string>((r) => (resolver = r))) })
    const { campo } = montar(ia)
    await userEvent.type(campo, 'texto original')
    await escolherModo(/^Corrigir/)
    expect(campo).toBeDisabled()
    await act(async () => resolver('Texto original.'))
    expect(campo).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Usar' }))
    expect(campo).toBeEnabled()
    expect(campo).toHaveValue('Texto original.')
  })

  it('"Descartar" mantém o texto; "Tentar de novo" pede de novo com o mesmo texto e modo', async () => {
    const ia = iaFalsa({ melhorar: vi.fn().mockResolvedValueOnce('Primeira').mockResolvedValueOnce('Segunda') })
    const { campo } = montar(ia)
    await userEvent.type(campo, 'texto original')
    await escolherModo(/^Mais formal/)
    const previa = await screen.findByRole('region', { name: 'Prévia do texto melhorado' })
    await within(previa).findByText('Primeira')

    await userEvent.click(within(previa).getByRole('button', { name: /Tentar de novo/ }))
    await within(previa).findByText('Segunda')
    expect(ia.melhorar).toHaveBeenNthCalledWith(2, 'texto original', 'formal')

    await userEvent.click(within(previa).getByRole('button', { name: 'Descartar' }))
    expect(campo).toHaveValue('texto original')
    expect(screen.queryByRole('region', { name: 'Prévia do texto melhorado' })).not.toBeInTheDocument()
  })

  it('erro da API (ex.: limite diário) vira toast com a mensagem, e o texto fica', async () => {
    const ia = iaFalsa({ melhorar: vi.fn().mockRejectedValue(new Error('Limite diário de IA atingido, volta amanhã.')) })
    const { campo } = montar(ia)
    await userEvent.type(campo, 'oi')
    await escolherModo(/^Corrigir/)
    await act(async () => {})
    expect(toast.error).toHaveBeenCalledWith('Limite diário de IA atingido, volta amanhã.')
    expect(campo).toHaveValue('oi')
    expect(screen.queryByRole('region', { name: 'Prévia do texto melhorado' })).not.toBeInTheDocument()
  })

  it('campo vazio: botão desabilitado com o motivo', () => {
    montar(iaFalsa())
    const botao = screen.getByRole('button', { name: 'Melhorar texto' })
    expect(botao).toBeDisabled()
    expect(botao).toHaveAccessibleDescription('Escreva uma mensagem para melhorar')
  })

  it('IA não configurada: ✨ e "Sugerir resposta" desabilitados com a dica, sem selo nem balão', async () => {
    const { campo } = montar(iaFalsa({ configurada: false, usosMelhorar: 0, dicaVista: false }))
    await userEvent.type(campo, 'um texto qualquer')
    const melhorar = screen.getByRole('button', { name: 'Melhorar texto' })
    expect(melhorar).toBeDisabled()
    expect(melhorar).toHaveAccessibleDescription('IA não configurada')
    const copiloto = screen.getByRole('button', { name: 'Sugerir resposta' })
    expect(copiloto).toBeDisabled()
    expect(copiloto).toHaveAccessibleDescription('IA não configurada')
    expect(screen.queryByText('Novo')).not.toBeInTheDocument()
    expect(screen.queryByRole('note', { name: 'Dica: Melhorar texto' })).not.toBeInTheDocument()
  })

  it('selo "Novo" até 3 usos', () => {
    const { unmount } = render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} ia={iaFalsa({ usosMelhorar: 2 })} />)
    expect(screen.getByText('Novo')).toBeInTheDocument()
    unmount()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} ia={iaFalsa({ usosMelhorar: 3 })} />)
    expect(screen.queryByText('Novo')).not.toBeInTheDocument()
  })

  it('dica da primeira vez: balão explicativo; "Entendi" marca como vista', async () => {
    const ia = iaFalsa({ dicaVista: false })
    montar(ia)
    const dica = screen.getByRole('note', { name: 'Dica: Melhorar texto' })
    expect(dica).toHaveTextContent(/prévia antes/)
    await userEvent.click(within(dica).getByRole('button', { name: 'Entendi' }))
    expect(ia.aoVerDica).toHaveBeenCalled()
  })

  it('dica já vista: sem balão', () => {
    montar(iaFalsa({ dicaVista: true }))
    expect(screen.queryByRole('note', { name: 'Dica: Melhorar texto' })).not.toBeInTheDocument()
  })

  it('pulso discreto quando o texto passa de 40 caracteres', async () => {
    const { campo } = montar(iaFalsa())
    const botao = () => screen.getByRole('button', { name: 'Melhorar texto' })
    await userEvent.type(campo, 'a'.repeat(40))
    expect(botao()).not.toHaveAttribute('data-pulsando')
    await userEvent.type(campo, 'b')
    expect(botao()).toHaveAttribute('data-pulsando')
  })

  it('modo nota: sem ✨ e sem copiloto', async () => {
    render(
      <CaixaEnvio
        aoEnviarTexto={vi.fn()}
        aoEnviarArquivo={vi.fn()}
        ia={iaFalsa()}
        nota={{ mencionaveis: [], aoEnviar: vi.fn() }}
      />,
    )
    expect(screen.getByRole('button', { name: 'Melhorar texto' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Nota interna/ }))
    expect(screen.queryByRole('button', { name: 'Melhorar texto' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sugerir resposta' })).not.toBeInTheDocument()
  })
})

describe('Copiloto', () => {
  it('mostra 3 sugestões; clicar coloca o texto na caixa sem enviar', async () => {
    const ia = iaFalsa()
    const { campo, aoEnviarTexto } = montar(ia)
    await userEvent.click(screen.getByRole('button', { name: 'Sugerir resposta' }))
    const painel = await screen.findByRole('region', { name: 'Sugestões de resposta' })
    const opcoes = await within(painel).findAllByRole('button', { name: /Temos sim|Um momento|Qual modelo/ })
    expect(opcoes).toHaveLength(3)
    await userEvent.click(opcoes[1]!)
    expect(campo).toHaveValue('Um momento, vou verificar.')
    expect(aoEnviarTexto).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Sugestões de resposta' })).not.toBeInTheDocument()
  })

  it('URL na prévia do Melhorar não vira link', async () => {
    const { campo } = montar(iaFalsa({ melhorar: vi.fn().mockResolvedValue('Veja *aqui*: https://example.test/plano') }))
    await userEvent.type(campo, 'veja aqui')
    await escolherModo(/^Corrigir/)
    const previa = await screen.findByRole('region', { name: 'Prévia do texto melhorado' })
    await within(previa).findByText('aqui', { selector: 'strong' })
    expect(within(previa).queryByRole('link')).not.toBeInTheDocument()
  })

  it('URL na sugestão não vira link; negrito continua', async () => {
    montar(iaFalsa({ sugerir: vi.fn().mockResolvedValue(['Veja *aqui*: https://example.test/plano']) }))
    await userEvent.click(screen.getByRole('button', { name: 'Sugerir resposta' }))
    const painel = await screen.findByRole('region', { name: 'Sugestões de resposta' })
    await within(painel).findByText('aqui', { selector: 'strong' })
    expect(within(painel).queryByRole('link')).not.toBeInTheDocument()
    expect(painel).toHaveTextContent('https://example.test/plano')
  })

  it('escolher uma sugestão fecha a prévia do Melhorar aberta', async () => {
    const { campo } = montar(iaFalsa())
    await userEvent.type(campo, 'oi')
    await escolherModo(/^Corrigir/)
    await screen.findByRole('region', { name: 'Prévia do texto melhorado' })
    await userEvent.click(screen.getByRole('button', { name: 'Sugerir resposta' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Temos sim!' }))
    expect(campo).toHaveValue('Temos sim!')
    expect(campo).toBeEnabled()
    expect(screen.queryByRole('region', { name: 'Prévia do texto melhorado' })).not.toBeInTheDocument()
  })

  it('enviar com anexo fecha a prévia e as sugestões', async () => {
    const aoEnviarArquivo = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={aoEnviarArquivo} ia={iaFalsa()} />)
    await userEvent.upload(screen.getByTestId('input-arquivo'), new File(['x'], 'foto.png', { type: 'image/png' }))
    await userEvent.type(screen.getByLabelText('Legenda'), 'legenda')
    await userEvent.click(screen.getByRole('button', { name: 'Sugerir resposta' }))
    await screen.findByRole('button', { name: 'Temos sim!' })
    await escolherModo(/^Corrigir/)
    await screen.findByRole('region', { name: 'Prévia do texto melhorado' })
    await userEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    expect(aoEnviarArquivo).toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Prévia do texto melhorado' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Sugestões de resposta' })).not.toBeInTheDocument()
  })

  it('agendar fecha as sugestões abertas', async () => {
    const aoAgendar = vi.fn().mockResolvedValue(undefined)
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} aoAgendar={aoAgendar} ia={iaFalsa()} />)
    await userEvent.type(screen.getByLabelText('Mensagem'), 'oi')
    await userEvent.click(screen.getByRole('button', { name: 'Sugerir resposta' }))
    await screen.findByRole('button', { name: 'Temos sim!' })
    await userEvent.click(screen.getByRole('button', { name: 'Mais opções de envio' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: /Agendar mensagem/ }))
    const dialogo = await screen.findByRole('dialog')
    await userEvent.click(within(dialogo).getAllByRole('button', { pressed: false })[0]!)
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Agendar' }))
    await act(async () => {})
    expect(aoAgendar).toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: 'Sugestões de resposta', hidden: true })).not.toBeInTheDocument()
  })

  it('carregando e erro aparecem no painel; "Gerar outras" pede de novo', async () => {
    let rejeitar!: (e: Error) => void
    const sugerir = vi
      .fn()
      .mockImplementationOnce(() => new Promise((_r, j) => (rejeitar = j)))
      .mockResolvedValueOnce(['Nova sugestão'])
    montar(iaFalsa({ sugerir }))
    await userEvent.click(screen.getByRole('button', { name: 'Sugerir resposta' }))
    expect(screen.getByRole('status', { name: 'Gerando sugestões' })).toBeInTheDocument()
    await act(async () => rejeitar(new Error('A IA não respondeu agora. Tente de novo.')))
    expect(screen.getByText('A IA não respondeu agora. Tente de novo.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Gerar outras sugestões' }))
    expect(await screen.findByRole('button', { name: 'Nova sugestão' })).toBeInTheDocument()
  })

  it('sem `sugerir` (conversa ainda não criada): sem botão de copiloto', () => {
    montar(iaFalsa({ sugerir: undefined }))
    expect(screen.queryByRole('button', { name: 'Sugerir resposta' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Melhorar texto' })).toBeInTheDocument()
  })
})
