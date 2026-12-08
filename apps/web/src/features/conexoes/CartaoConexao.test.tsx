import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Conexao, ConexaoStatus } from '@/lib/tipos'
import { CartaoConexao } from './CartaoConexao'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const base: Conexao = {
  id: 'cx1',
  conta_id: 'ct',
  criado_em: '2026-11-20T10:00:00Z',
  evolution_url: 'https://evolution.example.test',
  funil_entrada_id: 'f1',
  instancia: 'comercial-matriz-sao-paulo',
  nome: 'Comercial Matriz São Paulo — Atendimento de Vendas',
  numero: '5511987650001',
  status: 'conectado',
  status_atualizado_em: '2026-12-08T13:54:00',
  token_final4: 'a1b2',
}

function renderizar(status: ConexaoStatus) {
  const noop = vi.fn()
  render(
    <CartaoConexao
      conexao={{ ...base, status }}
      funil="Atendimento comercial"
      atendentes={[
        { usuarioId: 'u1', nome: 'Ana Beatriz Oliveira' },
        { usuarioId: 'u2', nome: 'José Carlos Nascimento Pereira' },
        { usuarioId: 'u3', nome: 'Fernanda Lima' },
        { usuarioId: 'u4', nome: 'Rafael Monteiro' },
      ]}
      aoQr={noop}
      aoEditar={noop}
      aoUsuarios={noop}
      aoDesconectar={noop}
      aoExcluir={noop}
      aoSincronizar={noop}
    />,
  )
}

describe('CartaoConexao', () => {
  it.each([
    ['conectado', 'Conectado', 'bg-sucesso-suave', 'bg-sucesso'],
    ['aguardando_qr', 'Aguardando QR', 'bg-aviso-suave', 'bg-aviso'],
    ['desconectado', 'Desconectado', 'bg-perigo-suave', 'bg-perigo'],
  ] as const)('status %s: rótulo e cor', (status, rotulo, fundo, ponto) => {
    renderizar(status)
    const selo = screen.getByText(rotulo).closest('[data-status]')!
    expect(selo).toHaveAttribute('data-status', status)
    expect(selo).toHaveClass(fundo)
    expect(selo.querySelector('span[aria-hidden]')).toHaveClass(ponto)
  })

  it('mostra número, funil, token mascarado, atendentes e "desde"', () => {
    renderizar('conectado')
    expect(screen.getByRole('heading', { name: base.nome })).toBeInTheDocument()
    expect(screen.getByText('(11) 98765-0001')).toBeInTheDocument()
    expect(screen.getByText('Atendimento comercial')).toBeInTheDocument()
    expect(screen.getByText('••••a1b2')).toBeInTheDocument()
    expect(screen.getByText('4 atendentes')).toBeInTheDocument()
    expect(screen.getByText(/^desde 08\/12(\/26)? 13:54$/)).toBeInTheDocument()
  })

  it('"Conectar" aparece só quando não está conectado', () => {
    renderizar('conectado')
    expect(screen.queryByRole('button', { name: 'Conectar' })).not.toBeInTheDocument()
    renderizar('aguardando_qr')
    expect(screen.getByRole('button', { name: 'Conectar' })).toBeInTheDocument()
  })
})
