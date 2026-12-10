import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ImportarDialog } from './ImportarDialog'
import { MAX_BYTES_IMPORTACAO } from './hooks'
import type { AnaliseImportacao } from './hooks'

const h = vi.hoisted(() => ({
  analisar: vi.fn(),
  importar: vi.fn(),
  sucesso: vi.fn(),
  gravando: false,
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: h.sucesso } }))
vi.mock('../funil/hooks-funis', () => ({
  useFunis: () => ({
    data: [
      {
        id: 'f1',
        nome: 'Vendas',
        etapas: [
          { id: 'e1', nome: 'Novo' },
          { id: 'e2', nome: 'Proposta' },
        ],
      },
    ],
  }),
}))
vi.mock('../tags/hooks', () => ({ useTags: () => ({ data: [{ id: 't1', nome: 'VIP' }] }) }))
vi.mock('../config/hooks', () => ({ useMembros: () => ({ data: [{ usuario_id: 'u1', nome: 'Ana Teste' }] }) }))
vi.mock('../conexoes/hooks', () => ({ useConexoes: () => ({ data: [{ id: 'c1', nome: 'WhatsApp Loja' }] }) }))
vi.mock('./hooks', async (original) => ({
  ...(await original<typeof import('./hooks')>()),
  useAnalisarImportacao: () => ({ mutateAsync: h.analisar, isPending: false }),
  useImportarAutomacoes: () => ({ mutate: h.importar, isPending: h.gravando }),
}))

const ANALISE: AnaliseImportacao = {
  formato: 'datacrazy',
  automacoes: [{ nome: 'Boas-vindas', grupo: 'Loja Exemplo', passos: 6 }],
  avisos: ['Criar lead: sem equivalente, ignorado (2×)'],
  podeCriar: { etapa: true, tag: true },
  referencias: [
    { chave: 'etapa:vendas|proposta', tipo: 'etapa', nome: 'Proposta', funil: 'Vendas', usos: 1, sugestao: 'e2' },
    { chave: 'etapa:garantia|analise', tipo: 'etapa', nome: 'Análise', funil: 'Garantia', usos: 2, sugestao: 'criar' },
    { chave: 'membro:dc:1', tipo: 'membro', nome: 'Atendente do DataCrazy (00000000)', usos: 1, sugestao: null },
    { chave: 'conexao:dc:1', tipo: 'conexao', nome: 'Conexão do DataCrazy (te-01)', usos: 1, sugestao: null },
  ],
}

function arquivo(conteudo: string, nome = 'fluxo.json') {
  return new File([conteudo], nome, { type: 'application/json' })
}

function montar() {
  render(
    <MemoryRouter>
      <ImportarDialog aberto aoMudar={() => {}} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  // Radix Select no jsdom.
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
  h.analisar.mockReset()
  h.importar.mockReset()
  h.sucesso.mockReset()
  h.gravando = false
})

describe('ImportarDialog', () => {
  it('mostra a correspondência com as sugestões e os avisos do que foi ignorado', async () => {
    h.analisar.mockResolvedValue(ANALISE)
    montar()
    await userEvent.upload(screen.getByTestId('arquivo-importacao'), arquivo('{"a":1}'))

    expect(h.analisar).toHaveBeenCalledWith({ a: 1 })
    expect(await screen.findByText(/DataCrazy · 1 automação · Boas-vindas/)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Correspondência de Vendas › Proposta' })).toHaveTextContent('Proposta')
    expect(screen.getByRole('combobox', { name: 'Correspondência de Garantia › Análise' })).toHaveTextContent(
      'Criar “Análise” em Garantia',
    )
    expect(screen.getByRole('combobox', { name: /Correspondência de Atendente do DataCrazy/ })).toHaveTextContent('Deixar vazio')
    expect(screen.getByRole('combobox', { name: /Correspondência de Conexão do DataCrazy/ })).toHaveTextContent('Qualquer conexão')
    expect(within(screen.getByRole('region', { name: 'O que foi ignorado' })).getByText(/Criar lead/)).toBeInTheDocument()
    // Atendente vazio avisa que o passo fica com erro.
    expect(screen.getByText(/fica com erro no editor/)).toBeInTheDocument()
  })

  it('confirma com as escolhas feitas na tela', async () => {
    h.analisar.mockResolvedValue(ANALISE)
    h.importar.mockImplementation((_c, op: { onSuccess: (r: { ids: string[] }) => void }) => op.onSuccess({ ids: ['x'] }))
    montar()
    await userEvent.upload(screen.getByTestId('arquivo-importacao'), arquivo('{"a":1}'))

    await userEvent.click(await screen.findByRole('combobox', { name: /Correspondência de Atendente do DataCrazy/ }))
    await userEvent.click(await screen.findByRole('option', { name: 'Ana Teste' }))
    await userEvent.click(screen.getByRole('combobox', { name: 'Correspondência de Garantia › Análise' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Novo' }))
    await userEvent.click(screen.getByRole('button', { name: 'Importar' }))

    expect(h.importar).toHaveBeenCalledWith(
      {
        arquivo: { a: 1 },
        correspondencias: {
          'etapa:vendas|proposta': 'e2',
          'etapa:garantia|analise': 'e1',
          'membro:dc:1': 'u1',
          'conexao:dc:1': null,
        },
      },
      expect.anything(),
    )
    expect(h.sucesso).toHaveBeenCalledWith('Automação importada como rascunho', expect.anything())
  })

  it('enquanto grava, o botão Importar fica desabilitado', async () => {
    h.analisar.mockResolvedValue(ANALISE)
    h.gravando = true
    montar()
    await userEvent.upload(screen.getByTestId('arquivo-importacao'), arquivo('{"a":1}'))
    await screen.findByText(/DataCrazy · 1 automação/)
    expect(screen.getByRole('button', { name: /Importar/ })).toBeDisabled()
  })

  it('sem permissão de criar, não oferece "Criar"', async () => {
    h.analisar.mockResolvedValue({
      ...ANALISE,
      podeCriar: { etapa: false, tag: false },
      referencias: [{ ...ANALISE.referencias[1]!, sugestao: null }],
    })
    montar()
    await userEvent.upload(screen.getByTestId('arquivo-importacao'), arquivo('{}'))
    await userEvent.click(await screen.findByRole('combobox', { name: 'Correspondência de Garantia › Análise' }))
    expect(screen.queryByRole('option', { name: /Criar/ })).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Deixar vazio' })).toBeInTheDocument()
  })

  it('arquivo que não é JSON, grande demais ou recusado pela API mostra a mensagem e não importa', async () => {
    montar()
    await userEvent.upload(screen.getByTestId('arquivo-importacao'), arquivo('isto não é json'))
    expect(await screen.findByRole('alert')).toHaveTextContent('O arquivo não é um JSON válido.')
    expect(h.analisar).not.toHaveBeenCalled()

    await userEvent.upload(screen.getByTestId('arquivo-importacao'), arquivo('x'.repeat(MAX_BYTES_IMPORTACAO + 1)))
    expect(await screen.findByRole('alert')).toHaveTextContent('O arquivo passa do limite de 900 KB.')

    h.analisar.mockRejectedValue(new Error('Formato não reconhecido. Use um arquivo exportado do Atendy ou do DataCrazy.'))
    await userEvent.upload(screen.getByTestId('arquivo-importacao'), arquivo('{"x":1}'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Formato não reconhecido')
    expect(screen.getByRole('button', { name: 'Importar' })).toBeDisabled()
    expect(h.importar).not.toHaveBeenCalled()
  })
})
