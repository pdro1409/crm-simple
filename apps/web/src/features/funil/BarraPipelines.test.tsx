import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DndContext } from '@dnd-kit/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Etapa } from '@/lib/tipos'
import { BarraPipelines } from './BarraPipelines'
import type { FunilComEtapas, GrupoFunil } from './hooks-funis'
import type { CardNegocio } from './hooks-quadro'
import { secoesPipelines } from './pipelines'

const h = vi.hoisted(() => ({ put: vi.fn(), patch: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, put: h.put, patch: h.patch } }
})

const etapa = (id: string, funil: string): Etapa =>
  ({ id, nome: id, posicao: 1, tipo: 'normal', cor: 'azul', funil_id: funil, conta_id: 'ct', criado_em: '' }) as Etapa

const funil = (id: string, nome: string, posicao: number, grupo: string | null, etapas = [etapa(`e-${id}`, id)]) =>
  ({ id, nome, posicao, grupo_id: grupo, descricao: null, conta_id: 'ct', criado_em: '', etapas }) as FunilComEtapas

const grupo = (id: string, nome: string, posicao: number) => ({ id, nome, posicao, conta_id: 'ct', criado_em: '' }) as GrupoFunil

const funis = [
  funil('f1', 'Vendas', 1, 'g1'),
  funil('f2', 'Pós-venda e renovação de contratos corporativos de longo prazo', 2, 'g1'),
  funil('f3', 'Suporte', 3, null),
  funil('f4', 'Rascunho sem etapas', 4, 'g2', []),
]
const grupos = [grupo('g1', 'Comercial', 1), grupo('g2', 'Interno', 2)]

function montar({
  gerencia = true,
  arrastando = null,
  lista = funis,
  listaGrupos = grupos,
}: { gerencia?: boolean; arrastando?: CardNegocio | null; lista?: FunilComEtapas[]; listaGrupos?: GrupoFunil[] } = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const aoEscolher = vi.fn()
  const aoAdicionar = vi.fn()
  render(
    <QueryClientProvider client={qc}>
      <DndContext>
        <BarraPipelines
          funis={lista}
          grupos={listaGrupos}
          ativoId="f1"
          contagens={{ f1: 1284, f2: 0 }}
          arrastando={arrastando}
          gerencia={gerencia}
          aoEscolher={aoEscolher}
          aoAdicionar={aoAdicionar}
          aoRecolher={vi.fn()}
        />
      </DndContext>
    </QueryClientProvider>,
  )
  return { aoEscolher, aoAdicionar }
}

const botaoFunil = (nome: string | RegExp) => screen.getByRole('button', { name: nome })

beforeEach(() => {
  localStorage.clear()
  h.put.mockReset().mockResolvedValue([])
  h.patch.mockReset().mockResolvedValue({})
})

describe('secoesPipelines', () => {
  it('grupos na ordem, "Sem grupo" no fim; grupo vazio aparece sem busca', () => {
    const s = secoesPipelines([funil('a', 'A', 1, null)], [grupo('g1', 'Comercial', 1)], '')
    expect(s.map((x) => [x.grupo?.nome ?? 'Sem grupo', x.funis.map((f) => f.id)])).toEqual([
      ['Comercial', []],
      ['Sem grupo', ['a']],
    ])
  })

  it('funil de grupo que sumiu vai para "Sem grupo"', () => {
    const s = secoesPipelines([funil('a', 'A', 1, 'apagado')], [], '')
    expect(s).toHaveLength(1)
    expect(s[0]?.grupo).toBeNull()
  })

  it('busca ignora acento e maiúsculas e esconde seções sem resultado', () => {
    const s = secoesPipelines(funis, grupos, 'POS-VENDA')
    expect(s.map((x) => x.funis.map((f) => f.id))).toEqual([['f2']])
  })
})

describe('BarraPipelines', () => {
  it('lista por grupo, marca o ativo e escolhe o funil', async () => {
    const { aoEscolher } = montar()
    expect(screen.getByRole('heading', { name: 'Pipelines' })).toBeInTheDocument()
    const comercial = screen.getByRole('region', { name: 'Comercial' })
    expect(within(comercial).getByRole('button', { name: /^Vendas/ })).toHaveAttribute('aria-current', 'page')
    expect(within(screen.getByRole('region', { name: 'Sem grupo' })).getByRole('button', { name: /^Suporte/ })).toBeInTheDocument()
    expect(botaoFunil(/^Vendas/)).toHaveTextContent('1284')
    await userEvent.click(botaoFunil(/^Suporte/))
    expect(aoEscolher).toHaveBeenCalledWith('f3')
  })

  it('busca filtra os funis e mostra quando não acha nada', async () => {
    montar()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar pipeline' }), 'supor')
    expect(botaoFunil(/^Suporte/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Vendas/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Comercial' })).not.toBeInTheDocument()
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Buscar pipeline' }))
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar pipeline' }), 'xyz')
    expect(screen.getByText('Nenhum pipeline encontrado')).toBeInTheDocument()
  })

  it('grupo recolhe e abre pela seta, e lembra no localStorage', async () => {
    montar()
    const cabecalho = within(screen.getByRole('region', { name: 'Comercial' })).getByRole('button', { name: /^Comercial/ })
    expect(cabecalho).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(cabecalho)
    expect(cabecalho).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: /^Vendas/ })).not.toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem('funil:grupos-recolhidos') ?? '[]')).toEqual(['g1'])
    await userEvent.click(cabecalho)
    expect(botaoFunil(/^Vendas/)).toBeInTheDocument()
  })

  it('busca abre o grupo recolhido que tem resultado', async () => {
    localStorage.setItem('funil:grupos-recolhidos', JSON.stringify(['g1']))
    montar()
    expect(screen.queryByRole('button', { name: /^Vendas/ })).not.toBeInTheDocument()
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar pipeline' }), 'vend')
    expect(botaoFunil(/^Vendas/)).toBeInTheDocument()
  })

  it('arrastando um card, o grupo recolhido abre sem mudar o que foi gravado', () => {
    localStorage.setItem('funil:grupos-recolhidos', JSON.stringify(['g1']))
    montar({ arrastando: { id: 'l1', etapa_id: 'e-f3', funil_id: 'f3' } as CardNegocio })
    expect(botaoFunil(/^Vendas/).closest('[data-alvo]')).toHaveAttribute('data-alvo', 'elegivel')
    expect(JSON.parse(localStorage.getItem('funil:grupos-recolhidos') ?? '[]')).toEqual(['g1'])
  })

  it('sem grupos, os funis aparecem sem cabeçalho de seção', () => {
    montar({ listaGrupos: [], lista: funis.map((f) => ({ ...f, grupo_id: null })) })
    expect(screen.queryByRole('region', { name: 'Sem grupo' })).not.toBeInTheDocument()
    expect(botaoFunil(/^Suporte/)).toBeInTheDocument()
  })

  it('sem arrasto, nenhum funil é alvo', () => {
    montar()
    expect(document.querySelectorAll('[data-alvo]')).toHaveLength(0)
  })

  it('arrastando: só funil de outro funil com etapas vira alvo', () => {
    montar({ arrastando: { id: 'l1', etapa_id: 'e-f1', funil_id: 'f1' } as CardNegocio })
    const alvo = (nome: RegExp) => botaoFunil(nome).closest('[data-alvo]')
    expect(alvo(/^Vendas/)).toBeNull()
    expect(alvo(/^Pós-venda/)).toHaveAttribute('data-alvo', 'elegivel')
    expect(alvo(/^Suporte/)).toHaveAttribute('data-alvo', 'elegivel')
    expect(alvo(/^Rascunho/)).toBeNull()
  })

  it('quem gerencia: Adicionar pipeline, ⠿ e menus; subir pelo menu reordena pela API', async () => {
    const { aoAdicionar } = montar()
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar pipeline' }))
    expect(aoAdicionar).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Reordenar Vendas' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Opções do grupo Comercial' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /^Opções de Pós-venda/ }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Subir' }))
    expect(h.put).toHaveBeenCalledWith('/api/funis/ordem', { funilIds: ['f2', 'f1', 'f3', 'f4'] })
  })

  it('o primeiro da seção não sobe', async () => {
    montar()
    await userEvent.click(screen.getByRole('button', { name: 'Opções de Vendas' }))
    expect(await screen.findByRole('menuitem', { name: 'Subir' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('sem funis.gerenciar: nada de adicionar, ⠿, menus de funil ou de grupo', () => {
    montar({ gerencia: false })
    expect(screen.queryByRole('button', { name: 'Adicionar pipeline' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Reordenar/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Opções de/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Opções do grupo/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Opções dos pipelines' })).not.toBeInTheDocument()
  })
})
