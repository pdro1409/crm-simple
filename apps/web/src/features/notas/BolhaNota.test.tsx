import type { ReactElement } from 'react'
import { render as renderBase, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { horaCurta } from '@/lib/formato'
import { BolhaNota } from './BolhaNota'
import { SeloMencao } from './SeloMencao'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const render = (ui: ReactElement) => renderBase(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>)

const membros = new Map([
  ['u1', { usuario_id: 'u1', nome: 'Ana Souza', foto_path: null }],
  ['u2', { usuario_id: 'u2', nome: 'Bruna Lima', foto_path: null }],
])

const nota = (extra: object = {}) => ({
  id: 'n1',
  autor_id: 'u1',
  texto: 'Oi @Bruna Lima, o cliente\npediu desconto. @Fulano não é menção',
  mencoes: ['u2'],
  criado_em: '2026-12-08T14:32:00Z',
  ...extra,
})

describe('BolhaNota', () => {
  it('cadeado + "Nota interna", autor, hora e texto com quebra de linha', () => {
    render(<BolhaNota nota={nota()} membros={membros} />)
    const balao = screen.getByRole('article', { name: 'Nota interna de Ana Souza' })
    expect(balao).toHaveClass('bg-nota')
    expect(balao.querySelector('svg.lucide-lock')).not.toBeNull()
    expect(screen.getByText('Nota interna')).toBeInTheDocument()
    expect(screen.getByText('Ana Souza')).toBeInTheDocument()
    expect(screen.getByText(horaCurta('2026-12-08T14:32:00Z'))).toBeInTheDocument()
    const p = balao.querySelector('p')!
    expect(p).toHaveClass('whitespace-pre-wrap')
    expect(p.textContent).toContain('cliente\npediu')
  })

  it('só os "@Nome" mencionados ficam em destaque', () => {
    render(<BolhaNota nota={nota()} membros={membros} />)
    const destaque = screen.getByText('@Bruna Lima')
    expect(destaque.tagName).toBe('STRONG')
    expect(destaque).toHaveClass('font-semibold', 'text-nota-mencao')
    expect(screen.queryByText('@Fulano')).toBeNull()
  })

  it('autor removido ou nulo: "Ex-membro"; membros carregando: sem nome', () => {
    const { unmount } = render(<BolhaNota nota={nota({ autor_id: null })} membros={membros} />)
    expect(screen.getByText('Ex-membro')).toBeInTheDocument()
    unmount()
    render(<BolhaNota nota={nota({ autor_id: 'u9' })} membros={membros} />)
    expect(screen.getByText('Ex-membro')).toBeInTheDocument()
    render(<BolhaNota nota={nota({ id: 'n2' })} membros={new Map()} />)
    expect(screen.getByRole('article', { name: 'Nota interna' })).toBeInTheDocument()
  })
})

describe('SeloMencao', () => {
  it('"@" em pílula com rótulo acessível', () => {
    render(<SeloMencao />)
    const selo = screen.getByRole('img', { name: 'Você foi mencionado' })
    expect(selo).toHaveTextContent('@')
    expect(selo).toHaveClass('bg-nota')
  })
})
