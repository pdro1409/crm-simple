import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import { CargosPagina } from './CargosPagina'
import type { Cargo } from './hooks'

const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn(), sucesso: vi.fn(), erro: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { success: h.sucesso, error: h.erro } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, get: h.get, post: h.post, patch: h.patch, delete: h.delete } }
})
vi.mock('../auth/sessao', () => ({ CHAVE_EU: 'eu' }))

const cargo = (over: Partial<Cargo> & Pick<Cargo, 'id' | 'nome'>): Cargo => ({
  sistema: false,
  acessoTotal: false,
  chaves: [],
  alcanceFunis: 'todos',
  alcanceLeads: 'todos',
  membros: 0,
  criadoEm: '',
  atualizadoEm: '',
  ...over,
})
const ADMIN = cargo({ id: 'adm', nome: 'Administrador', sistema: true, acessoTotal: true, membros: 1 })
const SUPERVISOR = cargo({ id: 'sup', nome: 'Supervisor', membros: 0 })
const ATENDENTE = cargo({
  id: 'at',
  nome: 'Atendente',
  membros: 3,
  chaves: ['mensagens.ver', 'mensagens.enviar', 'funil.ver', 'funil.mover', 'leads.ver', 'leads.editar'],
})

function abrir(cargos: Cargo[] = [ADMIN, ATENDENTE, SUPERVISOR]) {
  h.get.mockResolvedValue(cargos)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <CargosPagina />
    </QueryClientProvider>,
  )
}

const linha = (nome: string) => screen.getByText(nome, { selector: 'span' }).closest('li')!

beforeEach(() => {
  // Radix Switch mede o tamanho; Select usa ponteiro.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
  for (const f of Object.values(h)) f.mockReset()
})

describe('CargosPagina: lista', () => {
  it('Administrador com cadeado e sem ações; os outros com editar, duplicar e excluir', async () => {
    abrir()
    await screen.findByText('Atendente', { selector: 'span' })
    const adm = linha('Administrador')
    expect(within(adm).getByText('Acesso total')).toBeInTheDocument()
    expect(within(adm).getByText('1 usuário')).toBeInTheDocument()
    expect(within(adm).queryAllByRole('button')).toHaveLength(0)
    const at = linha('Atendente')
    expect(within(at).getByText('3 usuários')).toBeInTheDocument()
    expect(within(at).getByRole('button', { name: 'Editar Atendente' })).toBeInTheDocument()
    expect(within(at).getByRole('button', { name: 'Duplicar Atendente' })).toBeInTheDocument()
    expect(within(at).getByRole('button', { name: 'Excluir Atendente' })).toBeInTheDocument()
  })

  it('só o Administrador: vazio com "Novo cargo"', async () => {
    abrir([ADMIN])
    expect(await screen.findByText('Nenhum cargo além do Administrador.')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Novo cargo/ })).toHaveLength(2)
  })

  it('duplicar chama a rota', async () => {
    h.post.mockResolvedValueOnce(cargo({ id: 'c2', nome: 'Atendente (cópia)' }))
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Duplicar Atendente' }))
    expect(h.post).toHaveBeenCalledWith('/api/cargos/at/duplicar')
    await vi.waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Cargo duplicado', { description: 'Atendente (cópia)' }))
  })
})

describe('CargosPagina: editor', () => {
  it('o ver é o interruptor do grupo: desligado, as ações ficam desabilitadas e desmarcadas', async () => {
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Atendente' }))
    const mensagens = await screen.findByRole('group', { name: 'Mensagens' })
    const ver = within(mensagens).getByRole('switch', { name: 'Ver Mensagens' })
    const responder = within(mensagens).getByRole('checkbox', { name: 'Responder' })
    expect(ver).toBeChecked()
    expect(responder).toBeChecked()

    await userEvent.click(ver)
    expect(ver).not.toBeChecked()
    expect(responder).not.toBeChecked()
    expect(responder).toBeDisabled()

    // Religar não devolve as ações.
    await userEvent.click(ver)
    expect(responder).not.toBeChecked()
    expect(responder).toBeEnabled()

    // Configurações não tem interruptor; Conexões traz a dica de quem gerencia.
    const config = screen.getByRole('group', { name: 'Configurações' })
    expect(within(config).queryByRole('switch')).not.toBeInTheDocument()
    expect(within(config).getByRole('checkbox', { name: 'Conexões' })).toHaveAccessibleDescription(
      'Quem gerencia conexões escolhe quem atende cada número, inclusive a si mesmo.',
    )
  })

  it('novo cargo manda nome e chaves na ordem do catálogo', async () => {
    h.post.mockResolvedValueOnce(cargo({ id: 'n', nome: 'Vendas' }))
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Novo cargo' }))
    await userEvent.type(screen.getByLabelText('Nome'), '  Vendas ')
    const leads = screen.getByRole('group', { name: 'Leads' })
    expect(within(leads).getByRole('checkbox', { name: 'Excluir lead' })).toBeDisabled()
    await userEvent.click(within(leads).getByRole('switch', { name: 'Ver Leads' }))
    await userEvent.click(within(leads).getByRole('checkbox', { name: 'Excluir lead' }))
    await userEvent.click(within(screen.getByRole('group', { name: 'Configurações' })).getByRole('checkbox', { name: 'Tags' }))
    await userEvent.click(screen.getByRole('switch', { name: 'Ver Mensagens' }))
    await userEvent.click(screen.getByRole('button', { name: 'Criar cargo' }))
    expect(h.post).toHaveBeenCalledWith('/api/cargos', {
      nome: 'Vendas',
      chaves: ['mensagens.ver', 'leads.ver', 'leads.excluir', 'tags.gerenciar'],
      alcanceFunis: 'todos',
      alcanceLeads: 'todos',
    })
    await vi.waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Cargo criado', expect.anything()))
  })

  it('editar usa PATCH; nome duplicado aparece no campo', async () => {
    h.patch.mockRejectedValueOnce(new ApiError(409, 'duplicado', 'Já existe um cargo com esse nome.'))
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Atendente' }))
    const nome = screen.getByLabelText('Nome')
    await userEvent.clear(nome)
    await userEvent.type(nome, 'Supervisor')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(h.patch).toHaveBeenCalledWith('/api/cargos/at', {
      nome: 'Supervisor',
      chaves: ATENDENTE.chaves,
      alcanceFunis: 'todos',
      alcanceLeads: 'todos',
    })
    expect(await screen.findByText('Já existe um cargo com esse nome.')).toBeInTheDocument()
    expect(nome).toHaveAttribute('aria-invalid', 'true')
    expect(h.erro).not.toHaveBeenCalled()
  })

  it('alcance: padrão "todos"; escolher funis e leads restritos vai no corpo', async () => {
    h.patch.mockResolvedValueOnce(ATENDENTE)
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Atendente' }))
    const funis = screen.getByRole('radiogroup', { name: 'Funis que vê' })
    const leads = screen.getByRole('radiogroup', { name: 'Leads listados em Leads e Funil' })
    expect(within(funis).getByRole('radio', { name: /Vê todos os funis/ })).toBeChecked()
    expect(within(leads).getByRole('radio', { name: /Todos os leads/ })).toBeChecked()
    expect(leads).toHaveAccessibleDescription(/Quem vê a conversa sempre vê o lead dela/)

    await userEvent.click(within(funis).getByRole('radio', { name: /Só os funis em que está/ }))
    await userEvent.click(within(leads).getByRole('radio', { name: /Leads em que é o atendente principal/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(h.patch).toHaveBeenCalledWith('/api/cargos/at', {
      nome: 'Atendente',
      chaves: ATENDENTE.chaves,
      alcanceFunis: 'proprios',
      alcanceLeads: 'meus',
    })
  })

  it('cargo restrito mostra o alcance na lista; o padrão não aparece', async () => {
    const restrito = cargo({ id: 'r', nome: 'Vendas', membros: 2, alcanceFunis: 'proprios', alcanceLeads: 'funis' })
    abrir([ADMIN, ATENDENTE, restrito])
    await screen.findByText('Vendas', { selector: 'span' })
    expect(within(linha('Vendas')).getByText('2 usuários · Só os seus funis · Leads dos seus funis')).toBeInTheDocument()
    expect(within(linha('Atendente')).getByText('3 usuários')).toBeInTheDocument()
  })

  it('outros erros da API vão para o toast', async () => {
    h.patch.mockRejectedValueOnce(new ApiError(422, 'chave_sem_ver', 'Falta o ver.'))
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Atendente' }))
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await vi.waitFor(() => expect(h.erro).toHaveBeenCalledWith('Falta o ver.'))
  })
})

describe('CargosPagina: excluir', () => {
  it('sem usuários: confirmação simples, sem substituto', async () => {
    h.delete.mockResolvedValueOnce({ membrosMovidos: 0 })
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir Supervisor' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Excluir o cargo Supervisor?' })
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Excluir' }))
    expect(h.delete).toHaveBeenCalledWith('/api/cargos/sup', {})
  })

  it('com usuários: pede o cargo de destino e manda o substitutoId', async () => {
    h.delete.mockResolvedValueOnce({ membrosMovidos: 3 })
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir Atendente' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Excluir o cargo Atendente?' })
    expect(within(dialog).getByText('3 usuários usam este cargo. Mover para:')).toBeInTheDocument()
    const confirmar = within(dialog).getByRole('button', { name: 'Excluir' })
    expect(confirmar).toBeDisabled()

    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Mover para' }))
    const opcoes = await screen.findAllByRole('option')
    // O Administrador não aparece como destino.
    expect(opcoes.map((o) => o.textContent)).toEqual(['Supervisor'])
    await userEvent.click(screen.getByRole('option', { name: 'Supervisor' }))
    await userEvent.click(confirmar)
    expect(h.delete).toHaveBeenCalledWith('/api/cargos/at', { substitutoId: 'sup' })
    await vi.waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Cargo excluído', { description: '3 usuários → Supervisor' }))
  })
})
