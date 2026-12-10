import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Bolha } from './Bolha'
import type { MensagemVista } from './hooks-mensagens'

const h = vi.hoisted(() => ({ createSignedUrl: vi.fn() }))

vi.mock('@/lib/supabase', () => ({
  supabase: { storage: { from: () => ({ createSignedUrl: h.createSignedUrl }) } },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

let n = 0
beforeEach(() => {
  n = 0
  h.createSignedUrl.mockReset()
  h.createSignedUrl.mockImplementation(async () => {
    n += 1
    return { data: { signedUrl: `https://storage.test/u${n}` }, error: null }
  })
})

function comQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

const msg = (extra: Partial<MensagemVista>): MensagemVista => ({
  id: 'm1',
  conta_id: 'x',
  conversa_id: 'cv1',
  direcao: 'entrada',
  origem: 'lead',
  tipo: 'imagem',
  texto: null,
  midia_path: 'x/cv1/m1.png',
  midia_mime: 'image/png',
  midia_nome: null,
  status: 'recebida',
  externo_id: null,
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
  criado_em: '2026-12-08T10:00:00+00:00',
  tentado_em: '2026-12-08T10:00:00+00:00',
  ...extra,
})

describe('mídia com URL assinada', () => {
  it('imagem que falha ao carregar pede URL nova uma vez; se falhar de novo, fica indisponível', async () => {
    comQuery(<Bolha mensagem={msg({})} />)
    const img = await screen.findByRole('img')
    expect(img).toHaveAttribute('src', 'https://storage.test/u1')
    fireEvent.error(img)
    await waitFor(() => expect(screen.getByRole('img')).toHaveAttribute('src', 'https://storage.test/u2'))
    fireEvent.error(screen.getByRole('img'))
    expect(await screen.findByText('Imagem indisponível')).toBeInTheDocument()
    expect(h.createSignedUrl).toHaveBeenCalledTimes(2)
  })

  it('áudio que falha pede URL nova', async () => {
    const { container } = comQuery(<Bolha mensagem={msg({ tipo: 'audio', midia_path: 'x/cv1/m1.webm' })} />)
    await waitFor(() => expect(container.querySelector('audio')).toHaveAttribute('src', 'https://storage.test/u1'))
    fireEvent.error(container.querySelector('audio')!)
    await waitFor(() => expect(container.querySelector('audio')).toHaveAttribute('src', 'https://storage.test/u2'))
    fireEvent.error(container.querySelector('audio')!)
    expect(await screen.findByText('Não foi possível tocar o áudio')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Baixar' })).toBeInTheDocument()
  })

  it('documento pede a URL (como anexo) só no clique', async () => {
    const clique = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    comQuery(<Bolha mensagem={msg({ tipo: 'documento', midia_path: 'x/cv1/m1.pdf', midia_nome: 'proposta.pdf' })} />)
    expect(h.createSignedUrl).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Baixar proposta.pdf' }))
    await waitFor(() => expect(clique).toHaveBeenCalled())
    expect(h.createSignedUrl).toHaveBeenCalledWith('x/cv1/m1.pdf', 60, { download: 'proposta.pdf' })
    clique.mockRestore()
  })
})

describe('Reenviar por permissão', () => {
  const falha = msg({ direcao: 'saida', origem: 'crm', tipo: 'texto', texto: 'Olá', midia_path: null, midia_mime: null, status: 'falhou' })

  it('com mensagens.enviar (aoReenviar passado), mostra "Reenviar"', async () => {
    const aoReenviar = vi.fn()
    comQuery(<Bolha mensagem={falha} aoReenviar={aoReenviar} />)
    await userEvent.click(screen.getByRole('button', { name: /Reenviar/ }))
    expect(aoReenviar).toHaveBeenCalledWith(falha)
  })

  it('sem mensagens.enviar (sem aoReenviar), só o aviso de falha', () => {
    comQuery(<Bolha mensagem={falha} />)
    expect(screen.getByText('Não enviada')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Reenviar/ })).not.toBeInTheDocument()
  })
})
