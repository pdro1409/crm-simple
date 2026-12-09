import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Bolha } from './Bolha'
import { CaixaEnvio, type AssinaturaCaixa } from './CaixaEnvio'
import { corpoEnvio, type MensagemVista } from './hooks-mensagens'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

describe('corpoEnvio', () => {
  it('texto leva assinar no JSON; sem escolha, fica de fora (padrão da conta)', () => {
    expect(corpoEnvio({ tipo: 'texto', texto: 'Oi', assinar: true })).toEqual({
      caminho: 'mensagens',
      corpo: { texto: 'Oi', assinar: true },
    })
    expect(corpoEnvio({ tipo: 'texto', texto: 'Oi' }).corpo).toEqual({ texto: 'Oi' })
  })

  it('mídia leva assinar como "true"/"false" no multipart; áudio sempre "false"', () => {
    const arquivo = new File(['x'], 'a.png', { type: 'image/png' })
    const img = corpoEnvio({ tipo: 'imagem', arquivo, legenda: 'oi', assinar: true }).corpo as FormData
    expect(img.get('assinar')).toBe('true')
    expect(img.get('legenda')).toBe('oi')
    const audio = corpoEnvio({ tipo: 'audio', arquivo, assinar: true }).corpo as FormData
    expect(audio.get('assinar')).toBe('false')
  })
})

function Caixa({ assinatura, aoEnviarTexto = vi.fn() }: { assinatura: AssinaturaCaixa; aoEnviarTexto?: () => void }) {
  return (
    <TooltipProvider>
      <CaixaEnvio aoEnviarTexto={aoEnviarTexto} aoEnviarArquivo={vi.fn()} assinatura={assinatura} />
    </TooltipProvider>
  )
}

describe('botão de assinar', () => {
  it('mostra o estado e alterna', async () => {
    const alternar = vi.fn()
    const { rerender } = render(<Caixa assinatura={{ ligado: true, nome: 'Pedro · Suporte', alternar }} />)
    const botao = screen.getByRole('button', { name: 'Assinar como Pedro · Suporte' })
    expect(botao).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(botao)
    expect(alternar).toHaveBeenCalled()
    rerender(<Caixa assinatura={{ ligado: false, nome: 'Pedro · Suporte', alternar }} />)
    expect(screen.getByRole('button', { name: 'Assinar como Pedro · Suporte' })).toHaveAttribute('aria-pressed', 'false')
  })
})

const msg = (extra: Partial<MensagemVista>): MensagemVista => ({
  id: 'm1',
  conta_id: 'x',
  conversa_id: 'cv1',
  direcao: 'saida',
  origem: 'crm',
  tipo: 'texto',
  texto: 'Bom dia',
  midia_path: null,
  midia_mime: null,
  midia_nome: null,
  status: 'enviada',
  externo_id: 'ext1',
  enviado_por: null,
  erro: null,
  assinatura: null,
  responde_a_id: null,
  citacao_externo_id: null,
  citacao_previa: null,
  criado_em: new Date(2026, 11, 8, 10, 30).toISOString(),
  tentado_em: new Date(2026, 11, 8, 10, 30).toISOString(),
  ...extra,
})

describe('bolha com assinatura', () => {
  it('mostra o nome em negrito acima do texto', () => {
    render(<Bolha mensagem={msg({ assinatura: 'Pedro · Suporte' })} />)
    expect(screen.getByTestId('assinatura')).toHaveTextContent('Pedro · Suporte:')
    expect(screen.getByTestId('assinatura')).toHaveClass('font-semibold')
  })
  it('sem assinatura, nada a mais', () => {
    render(<Bolha mensagem={msg({})} />)
    expect(screen.queryByTestId('assinatura')).not.toBeInTheDocument()
  })
  it('na legenda de mídia também', () => {
    render(<Bolha mensagem={msg({ tipo: 'documento', midia_nome: 'a.pdf', texto: null, assinatura: 'Ana' })} />)
    expect(screen.getByTestId('assinatura')).toHaveTextContent('Ana:')
  })
})
