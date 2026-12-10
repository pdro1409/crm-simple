import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { secaoInicial, secoesPermitidas } from '../config/secoes'
import { mensagemErroEmail, prefixoAssinatura, useAssinar, validarArquivoFoto, validarNome, validarNomeAssinatura, type Perfil } from './hooks'

const h = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn(), del: vi.fn(), getUser: vi.fn(), updateUser: vi.fn() }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: h.getUser, updateUser: h.updateUser },
    storage: { from: () => ({ createSignedUrls: async (c: string[]) => ({ data: c.map((p) => ({ path: p, signedUrl: `https://cdn.example.test/${p}` })), error: null }) }) },
  },
}))
vi.mock('react-easy-crop', () => ({
  default: ({ onCropComplete }: { onCropComplete: (a: unknown, px: unknown) => void }) => (
    <button type="button" onClick={() => onCropComplete({}, { x: 10.4, y: 20.6, width: 300, height: 300 })}>
      quadro-recorte
    </button>
  ),
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, get: h.get, patch: h.patch, post: h.post, delete: h.del } }
})
vi.mock('../auth/sessao', () => ({
  useEuObrigatorio: () => ({ usuarioId: 'u1', contaId: 'ct', nome: 'Pedro', cargo: { id: 'cg', nome: 'Atendente', acessoTotal: false }, permissoes: [] }),
  useSessao: () => ({ sessao: { user: { email: 'pedro@example.test' } } }),
  CHAVE_EU: 'eu',
}))

import { EmpresaPagina, PerfilPagina } from './PerfilPagina'

const perfil = (extra: Partial<Perfil> = {}): Perfil => ({
  usuarioId: 'u1',
  contaId: 'ct',
  cargo: { id: 'cg', nome: 'Atendente', acessoTotal: false },
  nome: 'Pedro',
  nomeAssinatura: null,
  assinatura: 'Pedro',
  assinaturaPadrao: false,
  fotoPath: null,
  ...extra,
})

function comQuery(qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

beforeEach(() => {
  for (const f of [h.get, h.patch, h.post, h.del, h.getUser, h.updateUser]) f.mockReset()
  h.getUser.mockResolvedValue({ data: { user: { email: 'pedro@example.test', new_email: '' } }, error: null })
  localStorage.clear()
})

describe('validarNomeAssinatura', () => {
  it('aceita vazio e nomes comuns', () => {
    expect(validarNomeAssinatura('')).toBeNull()
    expect(validarNomeAssinatura('Pedro · Suporte')).toBeNull()
  })
  it('recusa asterisco, quebra de linha e mais de 60', () => {
    expect(validarNomeAssinatura('Pe*dro')).toMatch(/asterisco/)
    expect(validarNomeAssinatura('a\nb')).toMatch(/quebra/)
    expect(validarNomeAssinatura('x'.repeat(61))).toMatch(/60/)
  })
  it('prefixo como o WhatsApp recebe', () => {
    expect(prefixoAssinatura('Pedro · Suporte')).toBe('*Pedro · Suporte:*')
  })
})

describe('useAssinar (regra da conta)', () => {
  it('carregando: desligado e sem nome', () => {
    h.get.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useAssinar(), { wrapper: comQuery() })
    expect(result.current).toEqual({ estado: 'carregando', ligado: false, nome: null })
  })

  it('segue a conta: ligada com o nome efetivo; erro fica desligado', async () => {
    h.get.mockResolvedValue(perfil({ assinaturaPadrao: true, assinatura: 'Pedro · Suporte' }))
    const { result } = renderHook(() => useAssinar(), { wrapper: comQuery() })
    await waitFor(() => expect(result.current).toEqual({ estado: 'pronto', ligado: true, nome: 'Pedro · Suporte' }))
    h.get.mockRejectedValue(new Error('falhou'))
    const erro = renderHook(() => useAssinar(), { wrapper: comQuery() })
    await waitFor(() => expect(erro.result.current.estado).toBe('erro'))
    expect(erro.result.current.ligado).toBe(false)
  })
})

describe('validações do perfil', () => {
  it('nome: 1 a 120 caracteres', () => {
    expect(validarNome('Ana')).toBeNull()
    expect(validarNome('   ')).toMatch(/Informe/)
    expect(validarNome('x'.repeat(121))).toMatch(/120/)
  })
  it('foto: PNG, JPG ou WebP até 5 MB', () => {
    expect(validarArquivoFoto({ type: 'image/png', size: 1000 })).toBeNull()
    expect(validarArquivoFoto({ type: 'image/gif', size: 1000 })).toMatch(/PNG, JPG ou WebP/)
    expect(validarArquivoFoto({ type: 'image/jpeg', size: 5 * 1024 * 1024 + 1 })).toMatch(/5 MB/)
  })
  it('erros do Auth na troca de e-mail em português', () => {
    expect(mensagemErroEmail({ code: 'email_exists' })).toBe('Não foi possível usar este e-mail.')
    expect(mensagemErroEmail({ status: 429 })).toMatch(/Aguarde/)
    expect(mensagemErroEmail(new Error('x'))).toMatch(/Não foi possível/)
  })
})

describe('Meu perfil', () => {
  it('mostra dados, valida e salva o nome da assinatura', async () => {
    h.get.mockResolvedValue(perfil())
    h.patch.mockResolvedValue(perfil({ nomeAssinatura: 'Pedro · Suporte', assinatura: 'Pedro · Suporte' }))
    const Wrapper = comQuery()
    render(<PerfilPagina />, { wrapper: Wrapper })
    expect(await screen.findByText('Atendente')).toBeInTheDocument()

    expect(await screen.findByText('pedro@example.test')).toBeInTheDocument()
    const campo = screen.getByLabelText('Nome da assinatura')
    await userEvent.type(campo, 'Pedro*')
    expect(screen.getByRole('alert')).toHaveTextContent(/asterisco/)
    const salvarAssinatura = within(campo.closest('form')!).getByRole('button', { name: 'Salvar' })
    expect(salvarAssinatura).toBeDisabled()

    await userEvent.clear(campo)
    await userEvent.type(campo, 'Pedro · Suporte')
    expect(screen.getByTestId('previa-assinatura')).toHaveTextContent('Pedro · Suporte:')
    expect(screen.getByText('*Pedro · Suporte:*')).toBeInTheDocument()
    await userEvent.click(salvarAssinatura)
    expect(h.patch).toHaveBeenCalledWith('/api/eu/perfil', { nomeAssinatura: 'Pedro · Suporte' })
  })

  it('o toggle de som desliga e fica salvo', async () => {
    h.get.mockResolvedValue(perfil())
    render(<PerfilPagina />, { wrapper: comQuery() })
    const toggle = await screen.findByRole('switch', { name: 'Som de novas mensagens' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(localStorage.getItem('atendy:som-novas-mensagens:u1')).toBe('0')
  })
})

describe('Meu perfil: nome, foto e e-mail', () => {
  it('edita o nome', async () => {
    h.get.mockResolvedValue(perfil())
    h.patch.mockResolvedValue(perfil({ nome: 'Pedro Souza', assinatura: 'Pedro Souza' }))
    render(<PerfilPagina />, { wrapper: comQuery() })
    const campo = await screen.findByLabelText('Nome')
    await userEvent.clear(campo)
    await userEvent.type(campo, 'Pedro Souza')
    await userEvent.click(within(campo.closest('form')!).getByRole('button', { name: 'Salvar' }))
    expect(h.patch).toHaveBeenCalledWith('/api/eu/perfil', { nome: 'Pedro Souza' })
  })

  it('foto: escolhe, recorta e envia o recorte em pixels inteiros; tipo errado não abre o recorte', async () => {
    h.get.mockResolvedValue(perfil())
    h.post.mockResolvedValue(perfil({ fotoPath: 'ct/avatares/u1-abc.webp' }))
    render(<PerfilPagina />, { wrapper: comQuery() })
    const input = (await screen.findByTestId('input-foto')) as HTMLInputElement
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:foto')
    globalThis.URL.revokeObjectURL = vi.fn()

    await userEvent.upload(input, new File(['g'], 'a.gif', { type: 'image/gif' }), { applyAccept: false })
    expect(screen.queryByRole('dialog', { name: 'Ajustar foto' })).not.toBeInTheDocument()

    await userEvent.upload(input, new File(['p'], 'eu.png', { type: 'image/png' }))
    const dialog = await screen.findByRole('dialog', { name: 'Ajustar foto' })
    expect(within(dialog).getByRole('button', { name: 'Salvar foto' })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'quadro-recorte' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar foto' }))
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1))
    const [caminho, form] = h.post.mock.calls[0] as [string, FormData]
    expect(caminho).toBe('/api/eu/foto')
    expect(JSON.parse(form.get('recorte') as string)).toEqual({ x: 10, y: 21, largura: 300, altura: 300 })
    expect((form.get('arquivo') as File).name).toBe('eu.png')
  })

  it('com foto: Remover pede confirmação e chama a API', async () => {
    h.get.mockResolvedValue(perfil({ fotoPath: 'ct/avatares/u1-abc.webp' }))
    h.del.mockResolvedValue(perfil())
    render(<PerfilPagina />, { wrapper: comQuery() })
    await userEvent.click(await screen.findByRole('button', { name: 'Remover' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Remover foto' }))
    await waitFor(() => expect(h.del).toHaveBeenCalledWith('/api/eu/foto'))
  })

  it('troca de e-mail: pede pelo Auth e mostra a pendência com Reenviar e Cancelar', async () => {
    h.get.mockResolvedValue(perfil())
    h.updateUser.mockResolvedValue({ data: { user: { email: 'pedro@example.test', new_email: 'novo@example.test' } }, error: null })
    h.del.mockResolvedValue(undefined)
    render(<PerfilPagina />, { wrapper: comQuery() })
    await userEvent.click(await screen.findByRole('button', { name: 'Trocar e-mail' }))
    await userEvent.type(screen.getByLabelText('Novo e-mail'), 'Novo@Example.test')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar link' }))
    expect(h.updateUser).toHaveBeenCalledWith({ email: 'novo@example.test' }, expect.objectContaining({ emailRedirectTo: expect.any(String) }))
    const status = await screen.findByText(/Aguardando confirmação em/)
    expect(status).toHaveTextContent('novo@example.test')

    await userEvent.click(screen.getByRole('button', { name: 'Reenviar' }))
    expect(h.updateUser).toHaveBeenCalledTimes(2)
    expect(h.updateUser).toHaveBeenLastCalledWith({ email: 'novo@example.test' }, expect.anything())

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar troca' }))
    await waitFor(() => expect(h.del).toHaveBeenCalledWith('/api/eu/email-pendente'))
  })

  it('e-mail igual ao atual não pede troca', async () => {
    h.get.mockResolvedValue(perfil())
    render(<PerfilPagina />, { wrapper: comQuery() })
    await userEvent.click(await screen.findByRole('button', { name: 'Trocar e-mail' }))
    await userEvent.type(screen.getByLabelText('Novo e-mail'), 'pedro@example.test')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar link' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Este já é o seu e-mail.')
    expect(h.updateUser).not.toHaveBeenCalled()
  })
})

describe('Empresa', () => {
  it('liga a assinatura da conta pela API', async () => {
    h.get.mockResolvedValue(perfil({ cargo: { id: 'ca', nome: 'Administrador', acessoTotal: true } }))
    h.patch.mockResolvedValue({ id: 'ct', nome: 'Loja', assinaturaPadrao: true })
    render(<EmpresaPagina />, { wrapper: comQuery() })
    const toggle = await screen.findByRole('switch', { name: 'Assinar mensagens com o nome do atendente' })
    await userEvent.click(toggle)
    expect(h.patch).toHaveBeenCalledWith('/api/conta', { assinaturaPadrao: true })
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'))
  })
})

describe('guarda de seções', () => {
  const atendente = { cargo: { acessoTotal: false }, permissoes: ['mensagens.ver' as const] }
  const admin = { cargo: { acessoTotal: true }, permissoes: [] }
  it('sem permissão de configuração vê só Meu perfil; admin vê tudo com Meu perfil primeiro', () => {
    expect(secoesPermitidas(atendente).map((s) => s.caminho)).toEqual(['perfil'])
    expect(secoesPermitidas(admin).map((s) => s.caminho)).toEqual(['perfil', 'conexoes', 'usuarios', 'cargos', 'funis', 'tags', 'produtos', 'horario', 'empresa'])
  })
  it('seção inicial: Conexões para o admin, Meu perfil para quem não tem outra', () => {
    expect(secaoInicial(admin)?.caminho).toBe('conexoes')
    expect(secaoInicial(atendente)?.caminho).toBe('perfil')
  })
})
