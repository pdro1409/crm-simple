import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import { CamposFunil } from './CamposFunil'
import type { FunilCampo } from './hooks-campos'
import { chaveCamposFunil, lerOpcoes, useReordenarCampos } from './hooks-campos'

const h = vi.hoisted(() => ({
  campos: [] as unknown[],
  erro: null as unknown,
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  del: vi.fn(),
  sucesso: vi.fn(),
  toastErro: vi.fn(),
}))

vi.mock('@/lib/supabase', () => {
  const cadeia: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order']) cadeia[m] = () => cadeia
  cadeia.then = (ok: (r: unknown) => unknown) => ok({ data: h.erro ? null : h.campos, error: h.erro })
  return { supabase: { from: () => cadeia } }
})
vi.mock('@/lib/realtime', () => ({ useRealtime: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: h.toastErro, success: h.sucesso } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post, patch: h.patch, put: h.put, delete: h.del } }
})

const campo = (id: string, nome: string, tipo: string, posicao: number, opcoes: string[] | null = null): FunilCampo => ({
  id,
  nome,
  tipo,
  posicao,
  opcoes,
  funil_id: 'f1',
  conta_id: 'ct',
  criado_em: '',
})

function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <CamposFunil funilId="f1" />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  // Radix Select usa ponteiro e rola até a opção.
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
  h.campos = []
  h.erro = null
  for (const f of [h.post, h.patch, h.put, h.del, h.sucesso, h.toastErro]) f.mockReset()
})

describe('lerOpcoes', () => {
  it('apara, ignora linhas vazias e valida a regra da API', () => {
    expect(lerOpcoes(' Site \n\nIndicação\n')).toEqual({ opcoes: ['Site', 'Indicação'] })
    expect(lerOpcoes('  \n ')).toEqual({ erro: 'Informe ao menos uma opção.' })
    expect(lerOpcoes('A\nA')).toEqual({ erro: 'Opção repetida: "A"' })
    expect(lerOpcoes('x'.repeat(61))).toHaveProperty('erro')
    expect(lerOpcoes(Array.from({ length: 51 }, (_, i) => `o${i}`).join('\n'))).toEqual({ erro: 'Máximo de 50 opções.' })
  })
})

describe('CamposFunil', () => {
  it('lista os campos na ordem, com o tipo (que não se edita)', async () => {
    h.campos = [
      campo('c1', 'Origem do contato informada pelo cliente na primeira conversa', 'lista', 0, ['Site', 'Indicação']),
      campo('c2', 'Data da visita', 'data', 1),
      campo('c3', 'Tem CNH', 'sim_nao', 2),
    ]
    abrir()
    const nomes = await screen.findAllByRole('textbox', { name: /^Nome do campo/ })
    expect(nomes.map((i) => (i as HTMLInputElement).value)).toEqual([
      'Origem do contato informada pelo cliente na primeira conversa',
      'Data da visita',
      'Tem CNH',
    ])
    const lista = screen.getAllByRole('list').at(-1)!
    expect(within(lista).getByText('Lista')).toHaveAttribute('title', 'O tipo não muda depois de criado')
    expect(within(lista).getByText('Sim/Não')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Opções de Origem/ })).toHaveTextContent('2')
    expect(screen.queryByRole('combobox', { name: /Tipo do campo/ })).not.toBeInTheDocument()
  })

  it('vazio', async () => {
    abrir()
    expect(await screen.findByText(/Nenhum campo ainda/)).toBeInTheDocument()
  })

  it('erro ao carregar mostra "Tentar de novo"', async () => {
    h.erro = new Error('falhou')
    abrir()
    expect(await screen.findByText('Não foi possível carregar os campos.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
  })

  it('cria campo Lista com as opções', async () => {
    h.post.mockResolvedValueOnce(campo('c9', 'Origem', 'lista', 0, ['Site', 'Indicação']))
    abrir()
    await screen.findByText(/Nenhum campo ainda/)
    await userEvent.type(screen.getByRole('textbox', { name: 'Nome do novo campo' }), '  Origem ')
    await userEvent.click(screen.getByRole('combobox', { name: 'Tipo do novo campo' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Lista' }))
    await userEvent.type(screen.getByLabelText('Opções (uma por linha)'), 'Site{enter}Indicação')
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    expect(h.post).toHaveBeenCalledWith('/api/funis/f1/campos', { nome: 'Origem', tipo: 'lista', opcoes: ['Site', 'Indicação'] })
    expect(h.sucesso).toHaveBeenCalledWith('Campo criado')
  })

  it('Lista sem opções não chama a API; nome repetido aparece no formulário', async () => {
    abrir()
    await screen.findByText(/Nenhum campo ainda/)
    await userEvent.type(screen.getByRole('textbox', { name: 'Nome do novo campo' }), 'Origem')
    await userEvent.click(screen.getByRole('combobox', { name: 'Tipo do novo campo' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Lista' }))
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Informe ao menos uma opção.')
    expect(h.post).not.toHaveBeenCalled()

    h.post.mockRejectedValueOnce(new ApiError(409, 'nome_repetido', 'Já existe um campo com esse nome neste funil.'))
    await userEvent.click(screen.getByRole('combobox', { name: 'Tipo do novo campo' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Texto' }))
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Já existe um campo com esse nome neste funil.')
  })

  it('renomeia ao sair do campo; Esc volta o nome', async () => {
    h.campos = [campo('c1', 'Origem', 'texto', 0)]
    h.patch.mockResolvedValue({})
    abrir()
    const nome = await screen.findByRole('textbox', { name: 'Nome do campo Origem' })
    await userEvent.clear(nome)
    await userEvent.type(nome, 'Canal{escape}')
    expect(nome).toHaveValue('Origem')
    await userEvent.clear(nome)
    await userEvent.type(nome, 'Canal{enter}')
    expect(h.patch).toHaveBeenCalledWith('/api/funil-campos/c1', { nome: 'Canal' })
  })

  it('edita as opções da lista', async () => {
    h.campos = [campo('c1', 'Origem', 'lista', 0, ['Site'])]
    h.patch.mockResolvedValue({})
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Opções de Origem' }))
    const opcoes = screen.getByLabelText('Opções (uma por linha)')
    expect(opcoes).toHaveValue('Site')
    expect(screen.getByText('Tirar uma opção não apaga o que já foi preenchido.')).toBeInTheDocument()
    await userEvent.type(opcoes, '{enter}Instagram')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar opções' }))
    expect(h.patch).toHaveBeenCalledWith('/api/funil-campos/c1', { opcoes: ['Site', 'Instagram'] })
  })

  it('reordenar: PUT com todos os ids e a lista muda na hora', async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    qc.setQueryData(chaveCamposFunil('f1'), [campo('c1', 'Origem', 'texto', 0), campo('c2', 'Canal', 'texto', 1)])
    let soltar: (v: unknown) => void = () => {}
    h.put.mockReturnValueOnce(new Promise((r) => (soltar = r)))
    const { result } = renderHook(() => useReordenarCampos('f1'), {
      wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    })
    act(() => result.current.mutate(['c2', 'c1']))
    await waitFor(() => expect(h.put).toHaveBeenCalledWith('/api/funis/f1/campos/ordem', { ids: ['c2', 'c1'] }))
    expect(qc.getQueryData<FunilCampo[]>(chaveCamposFunil('f1'))?.map((c) => c.id)).toEqual(['c2', 'c1'])
    soltar([])
  })

  it('reordenar com erro volta a ordem e avisa', async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    qc.setQueryData(chaveCamposFunil('f1'), [campo('c1', 'Origem', 'texto', 0), campo('c2', 'Canal', 'texto', 1)])
    h.put.mockRejectedValueOnce(new ApiError(422, 'ordem_invalida', 'A ordem precisa conter exatamente os campos do funil.'))
    const { result } = renderHook(() => useReordenarCampos('f1'), {
      wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    })
    act(() => result.current.mutate(['c2', 'c1']))
    await waitFor(() => expect(h.toastErro).toHaveBeenCalledWith('A ordem precisa conter exatamente os campos do funil.'))
    expect(qc.getQueryData<FunilCampo[]>(chaveCamposFunil('f1'))?.map((c) => c.id)).toEqual(['c1', 'c2'])
  })

  it('excluir pede confirmação avisando que apaga os valores', async () => {
    h.campos = [campo('c1', 'Origem', 'texto', 0)]
    h.del.mockResolvedValue(undefined)
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir campo Origem' }))
    const dialogo = await screen.findByRole('alertdialog')
    expect(dialogo).toHaveTextContent('Os valores preenchidos nos negócios serão apagados.')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Excluir campo' }))
    expect(h.del).toHaveBeenCalledWith('/api/funil-campos/c1')
    expect(h.sucesso).toHaveBeenCalledWith('Campo excluído')
  })
})
