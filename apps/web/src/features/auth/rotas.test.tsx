import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RotaProtegida, RotaPublica } from './rotas'

const h = vi.hoisted(() => ({
  sessao: { sessao: null as unknown, carregandoSessao: false, expirou: false, limparExpirou: () => {} },
  eu: { isPending: false, isError: false, data: undefined as unknown, refetch: () => {} },
  sair: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('../mensagens/adiantar', () => ({ abreConversa: () => false, useAdiantarConversa: () => {} }))
vi.mock('./sessao', () => ({
  useSessao: () => h.sessao,
  useEu: () => h.eu,
  useNomeConta: () => ({ data: null }),
  sair: h.sair,
}))

const sessaoFalsa = { user: { id: 'u1', email: 'fernanda.oliveira@example.test' } }

function montar(caminho: string) {
  return render(
    <MemoryRouter initialEntries={[caminho]}>
      <Routes>
        <Route element={<RotaPublica />}>
          <Route path="/entrar" element={<p>Tela de login</p>} />
        </Route>
        <Route element={<RotaProtegida />}>
          <Route path="/" element={<p>Início</p>} />
          <Route path="/mensagens" element={<p>Inbox</p>} />
          <Route path="/funil" element={<p>Funil</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  h.sessao.sessao = null
  h.eu.data = undefined
  h.eu.isPending = false
})

describe('estado "sem acesso" (usuário logado sem conta)', () => {
  it('rota protegida mostra o aviso e o botão Sair', async () => {
    h.sessao.sessao = sessaoFalsa
    h.eu.data = null
    montar('/mensagens')
    expect(screen.getByText('Seu acesso ainda não foi liberado. Fale com o administrador da sua empresa.')).toBeInTheDocument()
    expect(screen.getByText('fernanda.oliveira@example.test')).toBeInTheDocument()
    screen.getByRole('button', { name: /Sair/ }).click()
    expect(h.sair).toHaveBeenCalled()
    expect(screen.queryByText('Inbox')).not.toBeInTheDocument()
  })

  it('login com sessão sem conta mostra o mesmo aviso, sem link de criar conta', () => {
    h.sessao.sessao = sessaoFalsa
    h.eu.data = null
    montar('/entrar')
    expect(screen.getByText(/Seu acesso ainda não foi liberado/)).toBeInTheDocument()
    expect(screen.queryByText(/Criar conta/i)).not.toBeInTheDocument()
  })
})

describe('redirecionamentos', () => {
  it('sem sessão vai para o login', () => {
    montar('/funil')
    expect(screen.getByText('Tela de login')).toBeInTheDocument()
  })

  it('já logado com conta sai do login para o início (a primeira tela do cargo)', () => {
    h.sessao.sessao = sessaoFalsa
    h.eu.data = {
      usuarioId: 'u1',
      contaId: 'c1',
      nome: 'Fernanda',
      cargo: { id: 'cg', nome: 'Administrador', acessoTotal: true },
      permissoes: [],
    }
    montar('/entrar')
    expect(screen.getByText('Início')).toBeInTheDocument()
  })
})
