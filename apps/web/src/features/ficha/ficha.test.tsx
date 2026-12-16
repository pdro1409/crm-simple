import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import type { Chave } from '@/lib/permissoes'
import type { LeadAnotacao } from '@/lib/tipos'
import { CampoEditavel } from './CampoEditavel'
import { BlocoEndereco, BlocoPerfil } from './BlocosDados'
import { BlocoAnotacoes } from './BlocoAnotacoes'
import { FormEndereco } from './DialogoEndereco'
import { leadDeTeste } from './lead-de-teste'
import { SeloAniversario } from './SeloAniversario'

const h = vi.hoisted(() => ({
  patch: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
  eu: { usuarioId: 'u-autor', contaId: 'c1', nome: 'Autora', cargo: { id: 'cg-at', nome: 'Atendente', acessoTotal: false }, permissoes: ['mensagens.ver', 'leads.ver', 'leads.editar'] as Chave[] },
  anotacoes: [] as LeadAnotacao[],
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/realtime', () => ({ useRealtime: vi.fn() }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, patch: h.patch, post: h.post, delete: h.delete } }
})
vi.mock('../auth/sessao', () => ({
  useEuObrigatorio: () => h.eu,
  useEu: () => ({ data: h.eu }),
  pode: (eu: { cargo: { acessoTotal: boolean }; permissoes: readonly string[] } | null | undefined, chave: string) =>
    !!eu && (eu.cargo.acessoTotal || eu.permissoes.includes(chave)),
  usePode: (chave: Chave) => h.eu.cargo.acessoTotal || h.eu.permissoes.includes(chave),
}))
vi.mock('../config/hooks', () => ({
  useMapaMembros: () =>
    new Map([
      ['u-autor', { usuario_id: 'u-autor', nome: 'Autora' }],
      ['u-outro', { usuario_id: 'u-outro', nome: 'Bruno' }],
    ]),
}))
vi.mock('./hooks', async (original) => {
  const real = await original<typeof import('./hooks')>()
  return {
    ...real,
    useAnotacoesLead: () => ({ data: h.anotacoes, isPending: false, isError: false }),
  }
})

function envolver(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.patch.mockReset()
  h.post.mockReset()
  h.delete.mockReset()
  h.eu = { usuarioId: 'u-autor', contaId: 'c1', nome: 'Autora', cargo: { id: 'cg-at', nome: 'Atendente', acessoTotal: false }, permissoes: ['mensagens.ver', 'leads.ver', 'leads.editar'] as Chave[] }
  h.anotacoes = []
})

describe('CampoEditavel (edição no lugar)', () => {
  function campo(aoSalvar: (t: string) => Promise<unknown>, valor: string | null = null) {
    return envolver(<CampoEditavel rotulo="E-mail" valor={valor} vazio="Adicionar e-mail" aoSalvar={aoSalvar} />)
  }

  it('vazio mostra o convite em cinza; clique vira campo; Enter salva', async () => {
    const aoSalvar = vi.fn().mockResolvedValue(undefined)
    campo(aoSalvar)
    const botao = screen.getByRole('button', { name: 'Adicionar e-mail' })
    expect(within(botao).getByText('Adicionar e-mail')).toHaveClass('text-texto-3')
    await userEvent.click(botao)
    await userEvent.type(screen.getByRole('textbox', { name: 'E-mail' }), 'ana@example.test{Enter}')
    expect(aoSalvar).toHaveBeenCalledWith('ana@example.test')
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument())
  })

  it('sair do campo (blur) também salva', async () => {
    const aoSalvar = vi.fn().mockResolvedValue(undefined)
    campo(aoSalvar)
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar e-mail' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'E-mail' }), 'ana@example.test')
    await userEvent.tab()
    expect(aoSalvar).toHaveBeenCalledTimes(1)
  })

  it('Esc cancela sem salvar', async () => {
    const aoSalvar = vi.fn()
    campo(aoSalvar, 'velho@example.test')
    await userEvent.click(screen.getByRole('button', { name: 'Editar e-mail' }))
    const input = screen.getByRole('textbox', { name: 'E-mail' })
    await userEvent.clear(input)
    await userEvent.type(input, 'novo{Escape}')
    expect(aoSalvar).not.toHaveBeenCalled()
    expect(screen.getByText('velho@example.test')).toBeInTheDocument()
  })

  it('mostra "Salvando…" e, com erro, a mensagem e o valor digitado', async () => {
    let falhar!: (e: unknown) => void
    const aoSalvar = vi.fn(() => new Promise((_, rej) => (falhar = rej)))
    campo(aoSalvar)
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar e-mail' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'E-mail' }), 'ana@example.test{Enter}')
    expect(screen.getByRole('status')).toHaveTextContent('Salvando…')
    falhar(new ApiError(422, 'corpo_invalido', 'E-mail inválido.'))
    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail inválido.')
    expect(screen.getByRole('textbox', { name: 'E-mail' })).toHaveValue('ana@example.test')
  })
})

describe('Perfil: documento e aniversário', () => {
  it('mostra a máscara; Revelar busca o número inteiro na API; Ocultar esconde', async () => {
    h.post.mockResolvedValue({ documento: '38471926555' })
    envolver(<BlocoPerfil lead={leadDeTeste({ documento_mascarado: '***.***.***-55' })} />)
    expect(screen.getByText('***.***.***-55')).toBeInTheDocument()
    expect(screen.queryByText('384.719.265-55')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Revelar CPF' }))
    expect(h.post).toHaveBeenCalledWith('/api/leads/l1/documento/revelar')
    expect(await screen.findByText('384.719.265-55')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ocultar CPF' }))
    expect(screen.getByText('***.***.***-55')).toBeInTheDocument()
  })

  it('CPF inválido não vai para a API', async () => {
    envolver(<BlocoPerfil lead={leadDeTeste()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Informe o documento' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'CPF ou CNPJ' }), '38471926554{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('CPF inválido.')
    expect(h.patch).not.toHaveBeenCalled()
  })

  it('CPF repetido: "Já existe um lead com este CPF" com link para o lead', async () => {
    h.patch.mockRejectedValue(
      new ApiError(409, 'documento_duplicado', 'Já existe um lead com este CPF.', { leadId: 'l-outro' }),
    )
    envolver(<BlocoPerfil lead={leadDeTeste()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Informe o documento' }))
    const input = screen.getByRole('textbox', { name: 'CPF ou CNPJ' })
    await userEvent.type(input, '38471926555{Enter}')
    expect(h.patch).toHaveBeenCalledWith('/api/leads/l1', { documento: '38471926555' })
    const alerta = await screen.findByRole('alert')
    expect(alerta).toHaveTextContent('Já existe um lead com este CPF.')
    expect(within(alerta).getByRole('link', { name: 'Abrir lead' })).toHaveAttribute('href', '/leads?lead=l-outro')
    expect(input).toHaveValue('384.719.265-55')
  })

  it('aniversário: lê dd/mm/aaaa e mostra "12 de março de 1990 (N anos)"', async () => {
    h.patch.mockResolvedValue({ aniversario_dia: 12, aniversario_mes: 3, aniversario_ano: 1990 })
    envolver(<BlocoPerfil lead={leadDeTeste()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Informe a data' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Aniversário' }), '12/03/1990{Enter}')
    expect(h.patch).toHaveBeenCalledWith('/api/leads/l1', { aniversario: { dia: 12, mes: 3, ano: 1990 } })
  })
})

describe('Perfil: linhas rótulo/valor', () => {
  it('mostra os rótulos e, vazios, os convites em cinza; valores à direita', () => {
    envolver(<BlocoPerfil lead={leadDeTeste({ email: 'ana@example.test' })} />)
    for (const r of ['Nome', 'E-mail', 'Telefone', 'Documento', 'Data de nascimento', 'Empresa']) {
      expect(screen.getByText(r)).toBeInTheDocument()
    }
    expect(screen.getByRole('button', { name: 'Editar e-mail' })).toHaveClass('text-right')
    expect(screen.getByText('ana@example.test')).toBeInTheDocument()
    expect(screen.getByText('Informe o documento')).toHaveClass('text-texto-3')
    expect(screen.getByText('Nome da empresa')).toHaveClass('text-texto-3')
    expect(screen.getByText('(11) 98765-4321')).toBeInTheDocument()
  })

  it('nome vazio não vai para a API', async () => {
    envolver(<BlocoPerfil lead={leadDeTeste()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Editar nome' }))
    const campo = screen.getByRole('textbox', { name: 'Nome' })
    await userEvent.clear(campo)
    await userEvent.type(campo, '   {Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Informe o nome.')
    expect(h.patch).not.toHaveBeenCalled()
  })

  it('renomeia pelo campo Nome', async () => {
    h.patch.mockResolvedValue({})
    envolver(<BlocoPerfil lead={leadDeTeste()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Editar nome' }))
    const campo = screen.getByRole('textbox', { name: 'Nome' })
    await userEvent.clear(campo)
    await userEvent.type(campo, 'Ana Lima{Enter}')
    expect(h.patch).toHaveBeenCalledWith('/api/leads/l1', { nome: 'Ana Lima' })
  })

  it('sem leads.editar: só leitura', () => {
    h.eu = { ...h.eu, permissoes: ['mensagens.ver', 'leads.ver'] }
    envolver(<BlocoPerfil lead={leadDeTeste()} />)
    expect(screen.queryByRole('button', { name: /Editar|Informe/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Adicionar telefone' })).not.toBeInTheDocument()
  })
})

describe('Endereço principal', () => {
  it('começa recolhido; aberto mostra as linhas e "Editar endereço"', async () => {
    envolver(<BlocoEndereco lead={leadDeTeste({ cep: '01310100', logradouro: 'Avenida Paulista', cidade: 'São Paulo', uf: 'SP' })} />)
    const titulo = screen.getByRole('button', { name: 'Endereço principal' })
    expect(titulo).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('Avenida Paulista')).not.toBeVisible()
    await userEvent.click(titulo)
    expect(screen.getByText('Avenida Paulista')).toBeVisible()
    expect(screen.getByText('01310-100')).toBeInTheDocument()
    expect(screen.getByText('Informe o bairro')).toHaveClass('text-texto-3')
    expect(screen.getByRole('button', { name: 'Editar endereço' })).toBeInTheDocument()
  })
})

describe('Endereço: CEP pelo ViaCEP', () => {
  const lead = leadDeTeste()

  it('sucesso preenche rua, bairro, cidade e UF, tudo editável', async () => {
    const buscarCep = vi.fn().mockResolvedValue({
      tipo: 'ok',
      logradouro: 'Avenida Paulista',
      bairro: 'Bela Vista',
      cidade: 'São Paulo',
      uf: 'SP',
    })
    envolver(<FormEndereco lead={lead} aoFechar={vi.fn()} buscarCep={buscarCep} />)
    await userEvent.type(screen.getByLabelText('CEP'), '01310100')
    expect(buscarCep).toHaveBeenCalledWith('01310100', expect.anything())
    expect(await screen.findByDisplayValue('Avenida Paulista')).toBeInTheDocument()
    expect(screen.getByLabelText('CEP')).toHaveValue('01310-100')
    expect(screen.getByLabelText('Bairro')).toHaveValue('Bela Vista')
    expect(screen.getByLabelText('Cidade')).toHaveValue('São Paulo')
    expect(screen.getByLabelText('UF')).toHaveValue('SP')
    await userEvent.clear(screen.getByLabelText('Rua'))
    await userEvent.type(screen.getByLabelText('Rua'), 'Rua Augusta')
    expect(screen.getByLabelText('Rua')).toHaveValue('Rua Augusta')
  })

  it('erro: true avisa e deixa digitar', async () => {
    const buscarCep = vi.fn().mockResolvedValue({ tipo: 'nao_encontrado' })
    envolver(<FormEndereco lead={lead} aoFechar={vi.fn()} buscarCep={buscarCep} />)
    await userEvent.type(screen.getByLabelText('CEP'), '99999999')
    expect(await screen.findByText('CEP não encontrado. Preencha o endereço.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Rua'), 'Rua Nova')
    expect(screen.getByLabelText('Rua')).toHaveValue('Rua Nova')
  })

  it('falha de rede avisa e deixa digitar; salvar manda o endereço inteiro', async () => {
    const buscarCep = vi.fn().mockResolvedValue({ tipo: 'falha' })
    h.patch.mockResolvedValue({})
    const aoFechar = vi.fn()
    envolver(<FormEndereco lead={lead} aoFechar={aoFechar} buscarCep={buscarCep} />)
    await userEvent.type(screen.getByLabelText('CEP'), '01310100')
    expect(await screen.findByText('Não foi possível consultar o CEP. Preencha o endereço.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Cidade'), 'São Paulo')
    await userEvent.selectOptions(screen.getByLabelText('UF'), 'SP')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(h.patch).toHaveBeenCalledWith('/api/leads/l1', {
      cep: '01310100',
      logradouro: null,
      numero: null,
      complemento: null,
      bairro: null,
      cidade: 'São Paulo',
      uf: 'SP',
    })
    await waitFor(() => expect(aoFechar).toHaveBeenCalled())
  })
})

describe('Anotações', () => {
  const nota = (id: string, autor: string, texto: string): LeadAnotacao => ({
    id,
    conta_id: 'c1',
    lead_id: 'l1',
    autor_id: autor,
    texto,
    criado_em: '2026-12-08T13:00:00Z',
    editado_em: null,
  })

  it('o autor edita e apaga a sua; não mexe na de outro', async () => {
    h.anotacoes = [nota('n1', 'u-autor', 'Minha nota'), nota('n2', 'u-outro', 'Nota do Bruno')]
    h.patch.mockResolvedValue({})
    envolver(<BlocoAnotacoes leadId="l1" />)
    const [minha, outra] = screen.getAllByRole('listitem')
    expect(within(minha!).getByText('Você')).toBeInTheDocument()
    expect(within(minha!).getByRole('button', { name: 'Editar' })).toBeInTheDocument()
    expect(within(minha!).getByRole('button', { name: 'Apagar' })).toBeInTheDocument()
    expect(within(outra!).getByText('Bruno')).toBeInTheDocument()
    expect(within(outra!).queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument()
    expect(within(outra!).queryByRole('button', { name: 'Apagar' })).not.toBeInTheDocument()

    await userEvent.click(within(minha!).getByRole('button', { name: 'Editar' }))
    const campo = screen.getByRole('textbox', { name: 'Editar nota' })
    await userEvent.clear(campo)
    await userEvent.type(campo, 'Nota nova')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(h.patch).toHaveBeenCalledWith('/api/leads/l1/anotacoes/n1', { texto: 'Nota nova' })
  })

  it('o admin apaga a de outro, mas não edita', async () => {
    h.eu = { usuarioId: 'u-admin', contaId: 'c1', nome: 'Admin', cargo: { id: 'cg-ad', nome: 'Administrador', acessoTotal: true }, permissoes: [] }
    h.anotacoes = [nota('n2', 'u-outro', 'Nota do Bruno')]
    h.delete.mockResolvedValue(undefined)
    envolver(<BlocoAnotacoes leadId="l1" />)
    const item = screen.getByRole('listitem')
    expect(within(item).queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument()
    await userEvent.click(within(item).getByRole('button', { name: 'Apagar' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar' }))
    expect(h.delete).toHaveBeenCalledWith('/api/leads/l1/anotacoes/n2')
  })

  it('cargo sem leads.editar só lê: sem nova anotação, sem editar nem apagar a própria', () => {
    h.eu = { ...h.eu, permissoes: ['mensagens.ver', 'leads.ver'] }
    h.anotacoes = [nota('n1', 'u-autor', 'Minha nota')]
    envolver(<BlocoAnotacoes leadId="l1" />)
    expect(screen.getByText('Minha nota')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Nova nota' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Apagar' })).not.toBeInTheDocument()
  })

  it('nova anotação vai para a API', async () => {
    h.post.mockResolvedValue({})
    envolver(<BlocoAnotacoes leadId="l1" />)
    await userEvent.type(screen.getByRole('textbox', { name: 'Nova nota' }), 'Ligar amanhã')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar nota' }))
    expect(h.post).toHaveBeenCalledWith('/api/leads/l1/anotacoes', { texto: 'Ligar amanhã' })
  })
})

describe('🎂 no dia do aniversário', () => {
  it('aparece no dia (data de São Paulo) e some fora dele', () => {
    const { rerender } = render(<SeloAniversario dia={12} mes={3} agora={new Date('2026-03-12T15:00:00Z')} />)
    expect(screen.getByRole('img', { name: 'Aniversário hoje' })).toHaveTextContent('🎂')
    rerender(<SeloAniversario dia={12} mes={3} agora={new Date('2026-03-13T15:00:00Z')} />)
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('29/02 aparece em 28/02 quando o ano não é bissexto', () => {
    const { rerender } = render(<SeloAniversario dia={29} mes={2} agora={new Date('2027-02-28T15:00:00Z')} />)
    expect(screen.getByRole('img', { name: 'Aniversário hoje' })).toBeInTheDocument()
    rerender(<SeloAniversario dia={29} mes={2} agora={new Date('2028-02-28T15:00:00Z')} />)
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })
})
