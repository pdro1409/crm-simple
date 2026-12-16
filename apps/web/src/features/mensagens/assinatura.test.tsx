import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Bolha } from './Bolha'
import { CaixaEnvio, type AssinaturaCaixa } from './CaixaEnvio'
import { corpoEnvio, type MensagemVista } from './hooks-mensagens'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

describe('corpoEnvio', () => {
  it('não manda `assinar`: a API segue a regra da conta', () => {
    expect(corpoEnvio({ tipo: 'texto', texto: 'Oi', assinatura: 'Pedro' })).toEqual({ caminho: 'mensagens', corpo: { texto: 'Oi' } })
    const arquivo = new File(['x'], 'a.png', { type: 'image/png' })
    const img = corpoEnvio({ tipo: 'imagem', arquivo, legenda: 'oi', assinatura: 'Pedro' }).corpo as FormData
    expect(img.has('assinar')).toBe(false)
    expect(img.get('legenda')).toBe('oi')
  })
})

describe('caixa de envio sem botão de assinar', () => {
  it('nem na fileira de ações nem na folha do celular (a assinatura é regra da conta)', async () => {
    const assinatura: AssinaturaCaixa = { ligado: true, nome: 'Pedro' }
    render(
      <TooltipProvider>
        <CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} aoAgendar={vi.fn()} assinatura={assinatura} />
      </TooltipProvider>,
    )
    expect(screen.queryByRole('button', { name: /Assinar/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações' }))
    expect(await screen.findByRole('dialog', { name: 'Mais ações' })).toBeInTheDocument()
    expect(screen.queryByText(/Assinar como/)).not.toBeInTheDocument()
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
  dados: null,
  apagada_em: null,
  editada_em: null,
  texto_anterior: null,
  transcricao: null,
  transcricao_status: null,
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
