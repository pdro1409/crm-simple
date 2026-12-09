import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import { inserirVariavel, MENSAGEM_PADRAO, previaResposta, validarMensagem } from './fora-horario'
import { RespostaForaHorario } from './RespostaForaHorario'

const h = vi.hoisted(() => ({
  linha: null as unknown,
  erroLeitura: null as unknown,
  put: vi.fn(),
  sucesso: vi.fn(),
  permissoes: ['automacoes.ver', 'automacoes.editar'] as string[],
}))

vi.mock('@/lib/supabase', () => {
  const consulta = {
    select: () => consulta,
    maybeSingle: () => Promise.resolve({ data: h.erroLeitura ? null : h.linha, error: h.erroLeitura }),
  }
  return { supabase: { from: () => consulta } }
})
vi.mock('../auth/sessao', () => ({
  useEuObrigatorio: () => ({ cargo: { acessoTotal: false }, permissoes: h.permissoes }),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: h.sucesso } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, put: h.put } }
})

function abrir({ temFaixas = true } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <RespostaForaHorario temFaixas={temFaixas} />
    </QueryClientProvider>,
  )
}

const salvar = () => screen.getByRole('button', { name: 'Salvar resposta fora do horário' })

beforeEach(() => {
  h.linha = null
  h.erroLeitura = null
  h.put.mockReset()
  h.sucesso.mockReset()
  h.permissoes = ['automacoes.ver', 'automacoes.editar']
})

describe('fora-horario (lógica)', () => {
  it('prévia troca as variáveis pelos exemplos', () => {
    expect(previaResposta(MENSAGEM_PADRAO)).toBe(
      'Olá, Maria! Nosso horário de atendimento já encerrou. Voltamos amanhã às 8h e respondemos assim que possível.',
    )
  })
  it('insere a variável no lugar da seleção e respeita o limite', () => {
    expect(inserirVariavel('Olá, !', 5, 5, '{nome}')).toEqual({ texto: 'Olá, {nome}!', cursor: 11 })
    expect(inserirVariavel('Olá, XX!', 5, 7, '{nome}')).toEqual({ texto: 'Olá, {nome}!', cursor: 11 })
    expect(inserirVariavel('x'.repeat(995), 995, 995, '{nome}')).toBeNull()
  })
  it('valida vazio e tamanho', () => {
    expect(validarMensagem('   ')).toBe('Escreva a mensagem.')
    expect(validarMensagem('x'.repeat(1001))).toBe('Use até 1000 caracteres.')
    expect(validarMensagem('oi')).toBeNull()
  })
})

describe('RespostaForaHorario', () => {
  it('nunca salva: desligada, com o texto padrão e a prévia', async () => {
    abrir()
    const chave = await screen.findByRole('switch', { name: 'Responder fora do horário' })
    expect(chave).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByLabelText('Mensagem')).toHaveValue(MENSAGEM_PADRAO)
    expect(screen.getByTestId('previa-fora-horario')).toHaveTextContent('⏰ Fora do horário')
    expect(screen.getByTestId('previa-fora-horario')).toHaveTextContent('Olá, Maria!')
    expect(salvar()).toBeDisabled()
    expect(screen.queryByText('Cadastre ao menos um horário para a resposta funcionar')).not.toBeInTheDocument()
  })

  it('sem faixas: aviso para cadastrar um horário', async () => {
    abrir({ temFaixas: false })
    expect(await screen.findByText('Cadastre ao menos um horário para a resposta funcionar')).toBeInTheDocument()
  })

  it('liga, insere variável no cursor e salva', async () => {
    h.linha = { ativo: false, mensagem: 'Oi, ! Voltamos.', atualizado_em: '2026-12-09T10:00:00Z' }
    h.put.mockResolvedValue({ ativo: true, mensagem: 'Oi, {nome}! Voltamos.', atualizadoEm: '2026-12-09T12:00:00Z' })
    abrir()
    const campo = (await screen.findByLabelText('Mensagem')) as HTMLTextAreaElement
    await userEvent.click(screen.getByRole('switch', { name: 'Responder fora do horário' }))
    campo.setSelectionRange(4, 4)
    fireEvent.select(campo)
    await userEvent.click(screen.getByRole('button', { name: /Inserir \{nome\}/ }))
    expect(campo).toHaveValue('Oi, {nome}! Voltamos.')
    expect(screen.getByTestId('previa-fora-horario')).toHaveTextContent('Oi, Maria! Voltamos.')
    expect(screen.getByText('21/1000')).toBeInTheDocument()

    await userEvent.click(salvar())
    expect(h.put).toHaveBeenCalledWith('/api/resposta-fora-horario', { ativo: true, mensagem: 'Oi, {nome}! Voltamos.' })
    await waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Resposta salva'))
    expect(await screen.findByText(/^Salvo às/)).toBeInTheDocument()
    expect(salvar()).toBeDisabled()
  })

  it('mensagem vazia: erro e não salva', async () => {
    abrir()
    const campo = await screen.findByLabelText('Mensagem')
    await userEvent.clear(campo)
    await userEvent.tab()
    expect(screen.getByRole('alert')).toHaveTextContent('Escreva a mensagem.')
    expect(campo).toHaveAttribute('aria-invalid', 'true')
    expect(salvar()).toBeDisabled()
  })

  it('salvando e erro ao salvar', async () => {
    let falhar: (e: unknown) => void = () => {}
    h.put.mockReturnValue(new Promise((_, rej) => (falhar = rej)))
    abrir()
    await userEvent.click(await screen.findByRole('switch', { name: 'Responder fora do horário' }))
    await userEvent.click(salvar())
    expect(salvar()).toHaveAttribute('aria-busy', 'true')
    falhar(new ApiError(500, 'erro_interno', 'Erro interno.'))
    expect(await screen.findByText('Erro interno.')).toBeInTheDocument()
  })

  it('sem automacoes.editar: só leitura', async () => {
    h.permissoes = ['automacoes.ver']
    h.linha = { ativo: true, mensagem: 'Voltamos {proxima_abertura}.', atualizado_em: '2026-12-09T10:00:00Z' }
    abrir()
    expect(await screen.findByText('Seu cargo só permite ver esta resposta.')).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Responder fora do horário' })).toBeDisabled()
    expect(screen.getByLabelText('Mensagem')).toHaveAttribute('readonly')
    expect(screen.queryByRole('button', { name: /Inserir/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Salvar resposta fora do horário' })).not.toBeInTheDocument()
    expect(screen.getByTestId('previa-fora-horario')).toHaveTextContent('Voltamos amanhã às 8h.')
  })

  it('403 ao salvar vira só leitura', async () => {
    h.put.mockRejectedValue(new ApiError(403, 'proibido', 'Seu cargo não permite esta ação.'))
    abrir()
    await userEvent.click(await screen.findByRole('switch', { name: 'Responder fora do horário' }))
    await userEvent.click(salvar())
    expect(await screen.findByText('Seu cargo só permite ver esta resposta.')).toBeInTheDocument()
  })

  it('carregando e erro de leitura', async () => {
    h.erroLeitura = new Error('falhou')
    abrir()
    expect(screen.getByLabelText('Carregando resposta fora do horário')).toBeInTheDocument()
    expect(await screen.findByText('Não foi possível carregar a resposta fora do horário.')).toBeInTheDocument()
  })
})
