import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import type { Chave } from '@/lib/permissoes'
import type { NegocioArquivo } from '@/lib/tipos'
import type { FunilComEtapas } from '../funil/hooks-funis'
import type { NegocioDetalhe, NegocioResumo, TotaisLead } from './hooks'

type Resposta = { data: unknown; error: null }

const h = vi.hoisted(() => ({
  patch: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
  respostas: [] as Resposta[],
  chamadas: [] as [string, unknown[]][],
  permissoes: new Set<string>(['negocios.editar', 'funil.mover', 'mensagens.ver', 'leads.ver']),
  negocio: null as unknown,
  arquivos: [] as unknown[],
  doLead: [] as unknown[],
  totais: undefined as unknown,
  conversas: [] as unknown[],
}))

function construtor(): unknown {
  const b: Record<string | symbol, unknown> = new Proxy(
    {},
    {
      get(_alvo, prop) {
        if (prop === 'then') {
          const r = h.respostas.shift() ?? { data: [], error: null }
          return (ok: (v: Resposta) => unknown, falha: (e: unknown) => unknown) => Promise.resolve(r).then(ok, falha)
        }
        return (...args: unknown[]) => {
          h.chamadas.push([String(prop), args])
          return b
        }
      },
    },
  )
  return b
}

vi.mock('@/lib/supabase', () => ({ supabase: { from: () => construtor() } }))
vi.mock('@/lib/realtime', () => ({ useRealtime: vi.fn() }))
vi.mock('@/lib/fotos-leads', () => ({ useFotoLead: () => null }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, patch: h.patch, post: h.post, delete: h.delete } }
})
vi.mock('../auth/sessao', () => ({ usePode: (c: Chave) => h.permissoes.has(c) }))
vi.mock('../config/hooks', () => ({ useMapaMembros: () => new Map([['u1', { usuario_id: 'u1', nome: 'Carla' }]]) }))
vi.mock('../mensagens/hooks-iniciar', () => ({ useConversasDoLead: () => ({ data: h.conversas }) }))

const funis = [
  {
    id: 'f1',
    nome: 'Vendas',
    etapas: [
      { id: 'e1', nome: 'Novo', tipo: 'normal', posicao: 1, funil_id: 'f1' },
      { id: 'e2', nome: 'Fechado', tipo: 'ganho', posicao: 2, funil_id: 'f1' },
      { id: 'e3', nome: 'Perdido', tipo: 'perdido', posicao: 3, funil_id: 'f1' },
    ],
  },
] as unknown as FunilComEtapas[]
vi.mock('../funil/hooks-funis', () => ({
  useFunis: () => ({ data: funis }),
  // O alcance em si é testado em hooks-funis; aqui todos os funis estão nele.
  useFunisDoAlcance: () => ({ data: funis }),
}))

vi.mock('./hooks', async (original) => ({
  ...(await original<typeof import('./hooks')>()),
  useNegocio: () => ({ data: h.negocio, isPending: false, isError: false }),
  useArquivosNegocio: () => ({ data: h.arquivos, isPending: false, isError: false }),
  useMovimentosNegocio: () => ({ data: [], isPending: false, isError: false }),
  useNegociosDoLead: () => ({ data: h.doLead, isPending: false, isError: false }),
  useTotaisLead: () => ({ data: h.totais, isPending: false }),
}))

import { BlocoNegocios } from './BlocoNegocios'
import { PainelNegocio } from './PainelNegocio'
import { useSalvarNoNegocio } from './SalvarNoNegocio'

const semEspaco = (t: string | null | undefined) => (t ?? '').replace(/\s/g, ' ')

function Local() {
  return <output data-testid="url">{useLocation().search}</output>
}

function envolver(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/leads?lead=l1']}>
        {ui}
        <Local />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const resumo = (id: string, etapa: string, titulo: string | null, valor: number | null): NegocioResumo => ({
  id,
  lead_id: 'l1',
  funil_id: 'f1',
  etapa_id: etapa,
  titulo,
  valor,
  fechado_em: etapa === 'e1' ? null : '2026-12-01T10:00:00Z',
  criado_em: '2026-12-01T10:00:00Z',
})

const LEAD = { id: 'l1', nome: 'Ana Souza', telefone: '5511987650001' }

beforeEach(() => {
  h.patch.mockReset()
  h.post.mockReset()
  h.delete.mockReset()
  h.respostas = []
  h.chamadas = []
  h.permissoes = new Set(['negocios.editar', 'funil.mover', 'mensagens.ver', 'leads.ver'])
})

describe('BlocoNegocios (ficha do lead)', () => {
  it('mostra Ganho, Em aberto e Perdido e a lista, perdidos incluídos; clicar abre o painel', async () => {
    h.totais = { ganho: 12000, em_aberto: 3500.5, perdido: 800 } satisfies TotaisLead
    h.doLead = [resumo('n1', 'e1', 'Plano anual', 3500.5), resumo('n2', 'e3', null, 800)]
    envolver(<BlocoNegocios lead={LEAD} />)

    expect(semEspaco(screen.getByTestId('total-ganho').textContent)).toBe('R$ 12.000,00')
    expect(semEspaco(screen.getByTestId('total-em_aberto').textContent)).toBe('R$ 3.500,50')
    expect(semEspaco(screen.getByTestId('total-perdido').textContent)).toBe('R$ 800,00')

    const lista = screen.getByRole('list', { name: 'Negócios do lead' })
    const aberto = within(lista).getByRole('button', { name: 'Abrir negócio Plano anual' })
    expect(aberto).toHaveTextContent('Vendas · Novo')
    expect(aberto).toHaveTextContent('Aberto')
    // Sem título: o nome do lead.
    const perdido = within(lista).getByRole('button', { name: 'Abrir negócio Ana Souza' })
    expect(perdido).toHaveTextContent('Perdido')

    await userEvent.click(aberto)
    expect(screen.getByTestId('url').textContent).toBe('?lead=l1&negocio=n1')
  })

  it('lead sem negócio: totais zerados e "Novo negócio" com negocios.editar', () => {
    h.totais = { ganho: 0, em_aberto: 0, perdido: 0 }
    h.doLead = []
    envolver(<BlocoNegocios lead={LEAD} />)
    expect(semEspaco(screen.getByTestId('total-ganho').textContent)).toBe('R$ 0,00')
    expect(screen.getByText('Sem negócios')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Novo negócio' })).toBeInTheDocument()
  })

  it('sem negocios.editar não oferece criar', () => {
    h.permissoes = new Set(['leads.ver'])
    h.totais = { ganho: 0, em_aberto: 0, perdido: 0 }
    h.doLead = []
    envolver(<BlocoNegocios lead={LEAD} />)
    expect(screen.queryByRole('button', { name: 'Novo negócio' })).not.toBeInTheDocument()
  })
})

function SalvarTeste() {
  const s = useSalvarNoNegocio(LEAD)
  return (
    <>
      <button type="button" onClick={() => s.iniciar('m1')}>
        Salvar documento
      </button>
      {s.dialogos}
    </>
  )
}

describe('Salvar no negócio', () => {
  it('um negócio aberto: salva direto nele', async () => {
    h.respostas = [{ data: [resumo('n1', 'e1', 'Plano anual', null)], error: null }]
    h.post.mockResolvedValue({ id: 'a1' })
    envolver(<SalvarTeste />)
    await userEvent.click(screen.getByRole('button', { name: 'Salvar documento' }))
    await waitFor(() => expect(h.post).toHaveBeenCalledWith('/api/negocios/n1/arquivos/da-mensagem', { mensagemId: 'm1' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    // Só os abertos: filtra por `fechado_em` nulo.
    expect(h.chamadas).toContainEqual(['is', ['fechado_em', null]])
  })

  it('vários abertos: pergunta qual e salva no escolhido', async () => {
    h.respostas = [{ data: [resumo('n1', 'e1', 'Plano anual', 1000), resumo('n2', 'e1', 'Renovação', null)], error: null }]
    h.post.mockResolvedValue({ id: 'a1' })
    envolver(<SalvarTeste />)
    await userEvent.click(screen.getByRole('button', { name: 'Salvar documento' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Salvar no negócio' })
    expect(h.post).not.toHaveBeenCalled()
    await userEvent.click(within(dialogo).getByRole('button', { name: /Renovação/ }))
    await waitFor(() => expect(h.post).toHaveBeenCalledWith('/api/negocios/n2/arquivos/da-mensagem', { mensagemId: 'm1' }))
  })

  it('nenhum aberto: oferece criar um', async () => {
    h.respostas = [{ data: [], error: null }]
    envolver(<SalvarTeste />)
    await userEvent.click(screen.getByRole('button', { name: 'Salvar documento' }))
    const dialogo = await screen.findByRole('dialog', { name: 'Salvar no negócio' })
    expect(within(dialogo).getByText('Nenhum negócio aberto')).toBeInTheDocument()
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Criar negócio' }))
    expect(await screen.findByRole('dialog', { name: 'Novo negócio' })).toHaveTextContent('Ana Souza')
  })

  it('erro da API vira toast curto', async () => {
    const { toast } = await import('sonner')
    h.respostas = [{ data: [resumo('n1', 'e1', null, null)], error: null }]
    h.post.mockRejectedValue(new ApiError(422, 'sem_midia', 'A mensagem não tem arquivo.'))
    envolver(<SalvarTeste />)
    await userEvent.click(screen.getByRole('button', { name: 'Salvar documento' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('A mensagem não tem arquivo.'))
  })
})

const DETALHE: NegocioDetalhe = {
  ...resumo('n1', 'e1', 'Plano anual', 1500),
  atualizado_em: '2026-12-01T10:00:00Z',
  criado_por: 'u1',
  ganho_por: null,
  numero: 12,
  valor_manual: true,
  lead: { id: 'l1', nome: 'Ana Souza', telefone: '5511987650001', foto_path: null },
}

describe('PainelNegocio', () => {
  beforeEach(() => {
    h.negocio = DETALHE
    h.arquivos = []
    h.conversas = [{ id: 'cv1', conexao_id: 'cx1', ultima_mensagem_em: '2026-12-01T10:00:00Z' }]
  })

  it('mostra título, situação, valor, etapa e o lead com "Abrir conversa"', () => {
    envolver(<PainelNegocio negocioId="n1" aoFechar={vi.fn()} />)
    const painel = screen.getByRole('dialog', { name: 'Negócio' })
    expect(within(painel).getByRole('heading', { name: 'Plano anual' })).toBeInTheDocument()
    expect(within(painel).getByText('Aberto')).toBeInTheDocument()
    expect(semEspaco(within(painel).getByRole('button', { name: 'Editar valor' }).textContent)).toContain('R$ 1.500,00')
    expect(within(painel).getByRole('link', { name: 'Ana Souza' })).toHaveAttribute('href', '/leads?lead=l1')
    expect(within(painel).getByRole('link', { name: 'Abrir conversa' })).toHaveAttribute('href', '/mensagens/cv1')
  })

  it('"Abrir conversa" leva à conversa mais recente do lead, qualquer que seja a ordem', () => {
    h.conversas = [
      { id: 'cv-sem', conexao_id: 'cx3', ultima_mensagem_em: null },
      { id: 'cv-antiga', conexao_id: 'cx1', ultima_mensagem_em: '2026-11-01T10:00:00Z' },
      { id: 'cv-nova', conexao_id: 'cx2', ultima_mensagem_em: '2026-12-05T10:00:00Z' },
    ]
    envolver(<PainelNegocio negocioId="n1" aoFechar={vi.fn()} />)
    expect(screen.getByRole('link', { name: 'Abrir conversa' })).toHaveAttribute('href', '/mensagens/cv-nova')
  })

  it('negócio que não existe mais: "Negócio não encontrado" com Fechar', async () => {
    h.negocio = null
    const aoFechar = vi.fn()
    envolver(<PainelNegocio negocioId="n1" aoFechar={aoFechar} />)
    const painel = screen.getByRole('dialog', { name: 'Negócio' })
    expect(within(painel).getByText('Negócio não encontrado')).toBeInTheDocument()
    await userEvent.click(within(painel).getByRole('button', { name: 'Fechar' }))
    expect(aoFechar).toHaveBeenCalled()
  })

  it('editar o valor chama o PATCH com o número', async () => {
    h.patch.mockResolvedValue({ ...DETALHE, valor: 2500 })
    envolver(<PainelNegocio negocioId="n1" aoFechar={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Editar valor' }))
    const campo = screen.getByRole('textbox', { name: 'Valor' })
    expect(campo).toHaveValue('1500')
    await userEvent.clear(campo)
    await userEvent.type(campo, '2.500,00{Enter}')
    await waitFor(() => expect(h.patch).toHaveBeenCalledWith('/api/negocios/n1', { valor: 2500 }))
  })

  it('valor inválido não chama a API', async () => {
    envolver(<PainelNegocio negocioId="n1" aoFechar={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Editar valor' }))
    const campo = screen.getByRole('textbox', { name: 'Valor' })
    await userEvent.clear(campo)
    await userEvent.type(campo, 'abc{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Valor inválido')
    expect(h.patch).not.toHaveBeenCalled()
  })

  it('arquivo acima de 20 MB: mensagem, sem chamar a API', async () => {
    envolver(<PainelNegocio negocioId="n1" aoFechar={vi.fn()} />)
    const grande = new File(['x'], 'contrato.pdf', { type: 'application/pdf' })
    Object.defineProperty(grande, 'size', { value: 21 * 1024 * 1024 })
    await userEvent.upload(screen.getByTestId('input-arquivo'), grande)
    expect(await screen.findByRole('alert')).toHaveTextContent('contrato.pdf: O arquivo passa do limite de 20 MB.')
    expect(h.post).not.toHaveBeenCalled()
  })

  it('a API recusa pelo tamanho (413): mostra a mensagem dela', async () => {
    h.post.mockRejectedValue(new ApiError(413, 'arquivo_grande', 'O arquivo passa do limite de 20 MB.'))
    envolver(<PainelNegocio negocioId="n1" aoFechar={vi.fn()} />)
    await userEvent.upload(screen.getByTestId('input-arquivo'), new File(['%PDF'], 'proposta.pdf', { type: 'application/pdf' }))
    await waitFor(() => expect(h.post).toHaveBeenCalledWith('/api/negocios/n1/arquivos', expect.any(FormData)))
    expect(await screen.findByRole('alert')).toHaveTextContent('proposta.pdf: O arquivo passa do limite de 20 MB.')
  })

  it('lista os arquivos com tamanho, data e quem enviou', () => {
    h.arquivos = [
      {
        id: 'a1',
        conta_id: 'c',
        negocio_id: 'n1',
        nome: 'Proposta assinada.pdf',
        path: 'c/n1/x.pdf',
        mime: 'application/pdf',
        tamanho: 2 * 1024 * 1024,
        enviado_por: 'u1',
        criado_em: '2026-12-02T13:00:00Z',
      } satisfies NegocioArquivo,
    ]
    envolver(<PainelNegocio negocioId="n1" aoFechar={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Proposta assinada.pdf' })).toBeInTheDocument()
    expect(screen.getByText(/2\.0 MB · .* · Carla/)).toBeInTheDocument()
  })

  it('sem negocios.editar: só leitura, sem envio de arquivo nem excluir', () => {
    h.permissoes = new Set(['mensagens.ver'])
    envolver(<PainelNegocio negocioId="n1" aoFechar={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Editar valor' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('input-arquivo')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Excluir negócio' })).not.toBeInTheDocument()
  })
})
