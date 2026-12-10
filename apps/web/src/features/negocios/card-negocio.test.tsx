import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AtividadesNegocio } from './AtividadesNegocio'
import { CamposNegocio, EditorCampo } from './CamposNegocio'
import {
  atrasada,
  ehEmpresa,
  foraDaLista,
  lerNumero,
  ordenarAtividades,
  padraoNovaAtividade,
  rotuloProdutos,
  rotuloVencimento,
  textoDoValor,
  totalItens,
  venceEmDe,
} from './formato-card'
import { ProdutosNegocio } from './ProdutosNegocio'

const h = vi.hoisted(() => ({
  itens: [] as unknown[],
  atividades: [] as unknown[],
  valores: [] as unknown[],
  campos: [] as unknown[],
  produtos: [] as unknown[],
  adicionar: vi.fn(),
  editarItem: vi.fn(),
  remover: vi.fn(),
  usarSoma: vi.fn(),
  criarAtividade: vi.fn(),
  editarAtividade: vi.fn(),
  apagarAtividade: vi.fn(),
  salvarCampo: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('./hooks-card', () => {
  const lida = (d: () => unknown[]) => () => ({ isPending: false, isError: false, data: d(), refetch: vi.fn() })
  const mut = (f: () => ReturnType<typeof vi.fn>) => () => ({ mutate: f(), isPending: false })
  return {
    useItensNegocio: lida(() => h.itens),
    useAtividadesNegocio: lida(() => h.atividades),
    useValoresCampos: lida(() => h.valores),
    useAdicionarItem: mut(() => h.adicionar),
    useEditarItem: mut(() => h.editarItem),
    useRemoverItem: mut(() => h.remover),
    useUsarSoma: mut(() => h.usarSoma),
    useCriarAtividade: mut(() => h.criarAtividade),
    useEditarAtividade: mut(() => h.editarAtividade),
    useApagarAtividade: mut(() => h.apagarAtividade),
    useSalvarCampo: mut(() => h.salvarCampo),
  }
})
vi.mock('../funil/hooks-campos', () => ({
  useCamposFunil: () => ({ isPending: false, isError: false, data: h.campos, refetch: vi.fn() }),
}))
vi.mock('../config/hooks-produtos', async (original) => ({
  ...(await original<typeof import('../config/hooks-produtos')>()),
  useProdutos: () => ({ isPending: false, data: h.produtos }),
}))

const AGORA = new Date('2026-12-09T15:00:00')

const item = (id: string, nome: string, quantidade: number, preco: number, arquivado_em: string | null = null) => ({
  id,
  negocio_id: 'n1',
  produto_id: `p-${id}`,
  quantidade,
  preco,
  criado_em: '2026-12-01T10:00:00Z',
  produto: { id: `p-${id}`, nome, arquivado_em },
})

const atividade = (id: string, titulo: string, vence_em: string, feita_em: string | null = null) => ({
  id,
  negocio_id: 'n1',
  conta_id: 'c',
  titulo,
  vence_em,
  feita_em,
  feita_por: null,
  criado_por: null,
  responsavel_id: null,
  criado_em: '',
  atualizado_em: '',
})

beforeEach(() => {
  h.itens = []
  h.atividades = []
  h.valores = []
  h.campos = []
  h.produtos = []
  for (const f of [h.adicionar, h.editarItem, h.remover, h.usarSoma, h.criarAtividade, h.editarAtividade, h.apagarAtividade, h.salvarCampo]) {
    f.mockReset()
  }
})

const semEspaco = (t: string | null | undefined) => (t ?? '').replace(/\s/g, ' ')

describe('ProdutosNegocio', () => {
  it('sem itens: "Sem produtos", sem total nem "Usar soma"', () => {
    render(<ProdutosNegocio negocioId="n1" valorManual podeEditar />)
    expect(screen.getByText('Sem produtos')).toBeInTheDocument()
    expect(screen.queryByText('Total')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Usar soma dos produtos' })).not.toBeInTheDocument()
  })

  it('itens com subtotal e total; "Usar soma" só com valor manual', async () => {
    h.itens = [item('i1', 'Plano anual', 2, 100), item('i2', 'Setup', 1, 50.5, '2026-01-01')]
    const { rerender } = render(<ProdutosNegocio negocioId="n1" valorManual podeEditar />)
    expect(semEspaco(document.querySelector('[data-total-itens]')?.textContent)).toBe('R$ 250,50')
    expect(screen.getByText('(arquivado)')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Usar soma dos produtos' }))
    expect(h.usarSoma).toHaveBeenCalledWith('n1', expect.anything())
    rerender(<ProdutosNegocio negocioId="n1" valorManual={false} podeEditar />)
    expect(screen.queryByRole('button', { name: 'Usar soma dos produtos' })).not.toBeInTheDocument()
  })

  it('editar quantidade e remover item', async () => {
    h.itens = [item('i1', 'Plano anual', 2, 100)]
    render(<ProdutosNegocio negocioId="n1" valorManual={false} podeEditar />)
    const qtd = screen.getByRole('textbox', { name: 'Quantidade de Plano anual' })
    await userEvent.clear(qtd)
    await userEvent.type(qtd, '3{Enter}')
    expect(h.editarItem).toHaveBeenCalledWith({ id: 'i1', negocioId: 'n1', quantidade: 3 }, expect.anything())
    await userEvent.click(screen.getByRole('button', { name: 'Remover Plano anual' }))
    expect(h.remover).toHaveBeenCalledWith({ id: 'i1', negocioId: 'n1' }, expect.anything())
  })

  it('adiciona do catálogo (só não arquivados)', async () => {
    // cmdk mede a lista.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    Element.prototype.scrollIntoView ??= () => {}
    h.produtos = [
      { id: 'p1', nome: 'Plano anual', preco: 1200, arquivado_em: null },
      { id: 'p2', nome: 'Antigo', preco: 10, arquivado_em: '2026-01-01' },
    ]
    render(<ProdutosNegocio negocioId="n1" valorManual={false} podeEditar />)
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar produto' }))
    expect(screen.queryByRole('option', { name: /Antigo/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('option', { name: /Plano anual/ }))
    expect(h.adicionar).toHaveBeenCalledWith({ negocioId: 'n1', produtoId: 'p1' }, expect.anything())
  })

  it('sem permissão: só leitura', () => {
    h.itens = [item('i1', 'Plano anual', 2, 100)]
    render(<ProdutosNegocio negocioId="n1" valorManual podeEditar={false} />)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(semEspaco(screen.getByText(/2 ×/).textContent)).toBe('2 × R$ 100,00')
  })
})

describe('AtividadesNegocio', () => {
  it('pendentes primeiro, atrasada marcada; marcar feita', async () => {
    h.atividades = [
      atividade('a3', 'Feita antes', '2026-12-01T10:00:00', '2026-12-02T10:00:00'),
      atividade('a2', 'Enviar proposta', '2026-12-10T14:00:00'),
      atividade('a1', 'Ligar', '2026-12-09T10:00:00'),
    ]
    render(<AtividadesNegocio negocioId="n1" podeEditar agora={AGORA} />)
    const itens = within(screen.getByRole('list', { name: 'Atividades do negócio' })).getAllByRole('listitem')
    expect(itens.map((i) => i.textContent)).toEqual([
      expect.stringContaining('Ligar'),
      expect.stringContaining('Enviar proposta'),
      expect.stringContaining('Feita antes'),
    ])
    expect(itens[0]!.querySelector('[data-atrasada]')).toHaveTextContent('Atrasada · hoje 10:00')
    expect(itens[1]!.querySelector('[data-atrasada]')).toBeNull()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Marcar "Ligar" como feita' }))
    expect(h.editarAtividade).toHaveBeenCalledWith({ id: 'a1', negocioId: 'n1', feita: true }, expect.anything())
  })

  it('vazio: "Sem atividades"; nova atividade exige título', async () => {
    render(<AtividadesNegocio negocioId="n1" podeEditar agora={AGORA} />)
    expect(screen.getByText('Sem atividades')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Nova atividade' }))
    await userEvent.click(screen.getByRole('button', { name: 'Criar atividade' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Informe o título.')
    expect(h.criarAtividade).not.toHaveBeenCalled()
    await userEvent.type(screen.getByRole('textbox', { name: 'Título' }), 'Ligar')
    await userEvent.click(screen.getByRole('button', { name: 'Criar atividade' }))
    expect(h.criarAtividade).toHaveBeenCalledWith(
      { negocioId: 'n1', titulo: 'Ligar', venceEm: new Date(2026, 11, 9, 16, 0).toISOString() },
      expect.anything(),
    )
  })

  it('sem permissão: sem criar, apagar ou marcar', () => {
    h.atividades = [atividade('a1', 'Ligar', '2026-12-10T10:00:00')]
    render(<AtividadesNegocio negocioId="n1" podeEditar={false} agora={AGORA} />)
    expect(screen.getByRole('checkbox')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Nova atividade' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Apagar/ })).not.toBeInTheDocument()
  })
})

const campo = (tipo: string, opcoes: string[] | null = null) => ({ id: `c-${tipo}`, nome: `Campo ${tipo}`, tipo, opcoes })

describe('EditorCampo', () => {
  it('texto: salva ao sair, vazio apaga', async () => {
    const aoSalvar = vi.fn()
    render(<EditorCampo campo={campo('texto')} valor="abc" podeEditar aoSalvar={aoSalvar} />)
    const input = screen.getByRole('textbox', { name: 'Campo texto' })
    await userEvent.clear(input)
    await userEvent.tab()
    expect(aoSalvar).toHaveBeenCalledWith(null)
  })

  it('texto: Esc volta ao valor salvo', async () => {
    const aoSalvar = vi.fn()
    render(<EditorCampo campo={campo('texto')} valor="abc" podeEditar aoSalvar={aoSalvar} />)
    const input = screen.getByRole('textbox', { name: 'Campo texto' })
    await userEvent.type(input, 'def{Escape}')
    expect(input).toHaveValue('abc')
  })

  it('número: aceita "1.234,5" e recusa texto', async () => {
    const aoSalvar = vi.fn()
    render(<EditorCampo campo={campo('numero')} valor={null} podeEditar aoSalvar={aoSalvar} />)
    const input = screen.getByRole('textbox', { name: 'Campo numero' })
    await userEvent.type(input, 'abc{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('Número inválido')
    expect(aoSalvar).not.toHaveBeenCalled()
    await userEvent.clear(input)
    await userEvent.type(input, '1.234,5{Enter}')
    expect(aoSalvar).toHaveBeenCalledWith(1234.5)
  })

  it('data: salva AAAA-MM-DD', async () => {
    const aoSalvar = vi.fn()
    render(<EditorCampo campo={campo('data')} valor={null} podeEditar aoSalvar={aoSalvar} />)
    const input = screen.getByLabelText('Campo data')
    fireEvent.change(input, { target: { value: '0002-12-25' } })
    fireEvent.change(input, { target: { value: '0202-12-25' } })
    fireEvent.change(input, { target: { value: '2026-12-25' } })
    expect(aoSalvar).not.toHaveBeenCalled()
    fireEvent.blur(input)
    expect(aoSalvar).toHaveBeenCalledTimes(1)
    expect(aoSalvar).toHaveBeenCalledWith('2026-12-25')
  })

  it('data: ano incompleto não salva; vazio apaga', () => {
    const aoSalvar = vi.fn()
    render(<EditorCampo campo={campo('data')} valor="2026-01-10" podeEditar aoSalvar={aoSalvar} />)
    const input = screen.getByLabelText('Campo data')
    fireEvent.change(input, { target: { value: '0020-01-10' } })
    fireEvent.blur(input)
    expect(aoSalvar).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(aoSalvar).toHaveBeenCalledWith(null)
  })

  it('lista: escolhe opção; valor fora da lista sinalizado', async () => {
    const aoSalvar = vi.fn()
    render(<EditorCampo campo={campo('lista', ['A', 'B'])} valor="Velha" podeEditar aoSalvar={aoSalvar} />)
    const select = screen.getByRole('combobox', { name: 'Campo lista' })
    expect(select).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('Valor fora da lista')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Velha (fora da lista)' })).toBeInTheDocument()
    await userEvent.selectOptions(select, 'B')
    expect(aoSalvar).toHaveBeenCalledWith('B')
  })

  it('sim/não: marca e desmarca', async () => {
    const aoSalvar = vi.fn()
    const { rerender } = render(<EditorCampo campo={campo('sim_nao')} valor={null} podeEditar aoSalvar={aoSalvar} />)
    await userEvent.click(screen.getByRole('button', { name: 'Sim' }))
    expect(aoSalvar).toHaveBeenLastCalledWith(true)
    rerender(<EditorCampo campo={campo('sim_nao')} valor={true} podeEditar aoSalvar={aoSalvar} />)
    expect(screen.getByRole('button', { name: 'Sim' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Sim' }))
    expect(aoSalvar).toHaveBeenLastCalledWith(null)
  })

  it('sem permissão: só o valor formatado', () => {
    render(<EditorCampo campo={campo('numero')} valor={1234.5} podeEditar={false} aoSalvar={vi.fn()} />)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByText('1.234,5')).toBeInTheDocument()
  })
})

describe('CamposNegocio', () => {
  it('funil sem campos', () => {
    render(<CamposNegocio negocioId="n1" funilId="f1" podeEditar />)
    expect(screen.getByText(/não tem campos adicionais/)).toBeInTheDocument()
  })

  it('salva o valor do campo pelo negócio', async () => {
    h.campos = [campo('sim_nao')]
    render(<CamposNegocio negocioId="n1" funilId="f1" podeEditar />)
    await userEvent.click(screen.getByRole('button', { name: 'Não' }))
    expect(h.salvarCampo).toHaveBeenCalledWith({ negocioId: 'n1', campoId: 'c-sim_nao', valor: false }, expect.anything())
  })
})

describe('formato do card', () => {
  it('selo e produtos', () => {
    expect(ehEmpresa('**.***.***/****-81')).toBe(true)
    expect(ehEmpresa('***.***.***-55')).toBe(false)
    expect(ehEmpresa(null)).toBe(false)
    expect(rotuloProdutos([])).toBe('Sem produto')
    expect(rotuloProdutos([{ quantidade: 1, preco: 1, produto: { nome: 'X' } }, { quantidade: 1, preco: 1, produto: null }])).toBe('X +1')
    expect(totalItens([{ quantidade: 3, preco: 0.1 }, { quantidade: 1, preco: 0.2 }])).toBe(0.5)
  })

  it('vencimento relativo e atraso', () => {
    expect(rotuloVencimento('2026-12-09T09:00:00', AGORA)).toBe('hoje 09:00')
    expect(rotuloVencimento('2026-12-10T14:00:00', AGORA)).toBe('amanhã 14:00')
    expect(rotuloVencimento('2026-12-08T18:00:00', AGORA)).toBe('ontem 18:00')
    expect(rotuloVencimento('2026-12-20T08:30:00', AGORA)).toBe('20/12 08:30')
    expect(rotuloVencimento('2027-01-05T08:30:00', AGORA)).toBe('05/01/27 08:30')
    expect(atrasada('2026-12-09T14:59:00', AGORA)).toBe(true)
    expect(atrasada('2026-12-09T15:01:00', AGORA)).toBe(false)
  })

  it('ordem das atividades, data e hora', () => {
    const l = ordenarAtividades([
      { id: 'f', vence_em: '2026-01-01', feita_em: '2026-01-02' },
      { id: 'b', vence_em: '2026-02-02', feita_em: null },
      { id: 'a', vence_em: '2026-02-01', feita_em: null },
    ])
    expect(l.map((a) => a.id)).toEqual(['a', 'b', 'f'])
    expect(venceEmDe('2026-02-30', '10:00')).toBeNull()
    expect(venceEmDe('2026-02-10', '25:00')).toBeNull()
    expect(venceEmDe('2026-02-10', '10:30')).toBe(new Date(2026, 1, 10, 10, 30).toISOString())
    expect(padraoNovaAtividade(new Date(2026, 11, 31, 23, 40))).toEqual({ data: '2027-01-01', hora: '00:00' })
  })

  it('números e valores de campo', () => {
    expect(lerNumero('')).toBeNull()
    expect(lerNumero('1.234,5')).toBe(1234.5)
    expect(lerNumero('-3')).toBe(-3)
    expect(lerNumero('1.000.000')).toBe(1000000)
    expect(lerNumero('12a')).toBeUndefined()
    expect(textoDoValor('sim_nao', false)).toBe('Não')
    expect(textoDoValor('data', '2026-03-12')).toBe('12/03/2026')
    expect(foraDaLista(['A'], 'B')).toBe(true)
    expect(foraDaLista(['A'], 'A')).toBe(false)
  })
})
