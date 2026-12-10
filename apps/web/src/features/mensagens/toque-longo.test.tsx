import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Bolha } from './Bolha'
import type { MensagemVista } from './hooks-mensagens'
import { ESPERA_TOQUE_LONGO } from './pressionar-longo'

vi.mock('../emoji/SeletorEmoji', () => ({ PainelEmoji: () => <div>Seletor completo</div> }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
import { toast } from 'sonner'

const msg = (extra: Partial<MensagemVista> = {}): MensagemVista => ({
  id: 'm1',
  conta_id: 'x',
  conversa_id: 'cv1',
  direcao: 'entrada',
  origem: 'lead',
  tipo: 'texto',
  texto: 'Oi, tudo bem?',
  midia_path: null,
  midia_mime: null,
  midia_nome: null,
  status: 'recebida',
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

/** A área que recebe o toque (coluna da bolha). */
function areaDaBolha() {
  return document.querySelector('[data-mensagem-id="m1"] > div') as HTMLElement
}

/** Menu aberto pelo toque longo (os botões do hover continuam no DOM, só escondidos por CSS). */
const menu = () => within(screen.getByRole('dialog', { name: 'Ações da mensagem' }))

function tocar(el: HTMLElement, x = 50, y = 50) {
  fireEvent.touchStart(el, { touches: [{ clientX: x, clientY: y }] })
}

describe('toque longo na bolha', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it(`abre o menu depois de ${ESPERA_TOQUE_LONGO} ms com reações, "+", Responder e Copiar texto`, () => {
    render(<Bolha mensagem={msg()} aoReagir={vi.fn()} aoResponder={vi.fn()} />)
    tocar(areaDaBolha())
    act(() => vi.advanceTimersByTime(ESPERA_TOQUE_LONGO - 50))
    expect(screen.queryByRole('dialog', { name: 'Ações da mensagem' })).not.toBeInTheDocument()
    act(() => vi.advanceTimersByTime(60))
    expect(menu().getByRole('button', { name: 'Reagir com 👍' })).toBeInTheDocument()
    expect(menu().getByRole('button', { name: 'Mais emojis' })).toBeInTheDocument()
    expect(menu().getByRole('button', { name: 'Responder' })).toBeInTheDocument()
    expect(menu().getByRole('button', { name: 'Copiar texto' })).toBeInTheDocument()
  })

  it('toque curto não abre o menu', () => {
    render(<Bolha mensagem={msg()} aoReagir={vi.fn()} aoResponder={vi.fn()} />)
    const el = areaDaBolha()
    tocar(el)
    act(() => vi.advanceTimersByTime(200))
    fireEvent.touchEnd(el)
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.queryByRole('dialog', { name: 'Ações da mensagem' })).not.toBeInTheDocument()
  })

  it('mexer o dedo (rolagem ou deslize) cancela o toque longo', () => {
    render(<Bolha mensagem={msg()} aoReagir={vi.fn()} aoResponder={vi.fn()} />)
    const el = areaDaBolha()
    tocar(el, 50, 50)
    fireEvent.touchMove(el, { touches: [{ clientX: 50, clientY: 80 }] })
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.queryByRole('dialog', { name: 'Ações da mensagem' })).not.toBeInTheDocument()
  })

  it('reação rápida reage e fecha; a reação que já é a do CRM remove', () => {
    const aoReagir = vi.fn()
    const { rerender } = render(<Bolha mensagem={msg()} aoReagir={aoReagir} />)
    tocar(areaDaBolha())
    act(() => vi.advanceTimersByTime(ESPERA_TOQUE_LONGO))
    fireEvent.click(menu().getByRole('button', { name: 'Reagir com ❤️' }))
    expect(aoReagir).toHaveBeenLastCalledWith('❤️')
    expect(screen.queryByRole('dialog', { name: 'Ações da mensagem' })).not.toBeInTheDocument()

    const usuario = {
      id: 'r2',
      conta_id: 'x',
      conversa_id: 'cv1',
      mensagem_id: 'm1',
      autor: 'usuario' as const,
      usuario_id: 'u1',
      emoji: '❤️',
      criado_em: '',
      atualizado_em: '',
    }
    rerender(<Bolha mensagem={msg()} aoReagir={aoReagir} reacoes={{ usuario }} />)
    tocar(areaDaBolha())
    act(() => vi.advanceTimersByTime(ESPERA_TOQUE_LONGO))
    fireEvent.click(menu().getByRole('button', { name: 'Reagir com ❤️' }))
    expect(aoReagir).toHaveBeenLastCalledWith('')
  })

  it('"+" troca para o seletor completo no mesmo menu', () => {
    render(<Bolha mensagem={msg()} aoReagir={vi.fn()} />)
    tocar(areaDaBolha())
    act(() => vi.advanceTimersByTime(ESPERA_TOQUE_LONGO))
    fireEvent.click(menu().getByRole('button', { name: 'Mais emojis' }))
    expect(menu().getByText('Seletor completo')).toBeInTheDocument()
    expect(menu().queryByRole('button', { name: 'Reagir com 👍' })).not.toBeInTheDocument()
    expect(menu().queryByRole('button', { name: 'Copiar texto' })).not.toBeInTheDocument()
  })

  it('Responder chama a resposta e fecha', () => {
    const aoResponder = vi.fn()
    render(<Bolha mensagem={msg()} aoResponder={aoResponder} />)
    tocar(areaDaBolha())
    act(() => vi.advanceTimersByTime(ESPERA_TOQUE_LONGO))
    fireEvent.click(menu().getByRole('button', { name: 'Responder' }))
    expect(aoResponder).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog', { name: 'Ações da mensagem' })).not.toBeInTheDocument()
  })

  it('Copiar texto copia o texto da mensagem', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<Bolha mensagem={msg()} />)
    tocar(areaDaBolha())
    act(() => vi.advanceTimersByTime(ESPERA_TOQUE_LONGO))
    await act(async () => {
      fireEvent.click(menu().getByRole('button', { name: 'Copiar texto' }))
    })
    expect(writeText).toHaveBeenCalledWith('Oi, tudo bem?')
    expect(toast.success).toHaveBeenCalledWith('Texto copiado')
  })

  it('sem id do WhatsApp: reagir e responder desabilitados, copiar continua', () => {
    render(
      <Bolha
        mensagem={msg({ externo_id: null, direcao: 'saida', origem: 'crm', status: 'pendente' })}
        aoReagir={vi.fn()}
        aoResponder={vi.fn()}
      />,
    )
    tocar(areaDaBolha())
    act(() => vi.advanceTimersByTime(ESPERA_TOQUE_LONGO))
    expect(menu().getByRole('button', { name: 'Reagir com 👍' })).toBeDisabled()
    expect(menu().getByRole('button', { name: 'Responder' })).toBeDisabled()
    expect(menu().getByRole('button', { name: 'Copiar texto' })).toBeEnabled()
    expect(screen.getByText('Aguardando confirmação do WhatsApp')).toBeInTheDocument()
  })

  it('fim do toque depois de abrir cancela o clique sintético', () => {
    render(<Bolha mensagem={msg()} aoReagir={vi.fn()} />)
    const el = areaDaBolha()
    tocar(el)
    act(() => vi.advanceTimersByTime(ESPERA_TOQUE_LONGO))
    const fim = fireEvent.touchEnd(el)
    expect(fim).toBe(false)
  })
})
