import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { caminhoFavoritaDe, deduplicarRecentes } from '../mensagens/hooks-figurinhas'
import { corpoEnvio } from '../mensagens/hooks-mensagens'
import { PainelFigurinhas } from './PainelFigurinhas'
import { SeletorEmoji } from './SeletorEmoji'

type Consulta<T> = { isPending: boolean; isError: boolean; data?: T; refetch: () => void }

const h = vi.hoisted(() => ({
  favoritas: { isPending: false, isError: false, data: [], refetch: vi.fn() } as Consulta<{ id: string; midia_path: string }[]>,
  recentes: { isPending: false, isError: false, data: [], refetch: vi.fn() } as Consulta<{ id: string; midia_path: string; chave: string }[]>,
  toastErro: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: { error: h.toastErro, success: vi.fn() } }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/api', () => ({ api: {}, avisarErro: vi.fn(), mensagemDeErro: String, ApiError: class {} }))
vi.mock('../auth/sessao', () => ({ useEu: () => ({ data: { usuarioId: 'u1' } }) }))
vi.mock('../mensagens/use-midia', () => ({
  useMidia: (path: string) => ({ url: `https://storage.test/${path}`, carregando: false, indisponivel: false, aoErro: vi.fn(), aoCarregar: vi.fn() }),
}))
vi.mock('../mensagens/hooks-figurinhas', async (original) => ({
  ...(await original<typeof import('../mensagens/hooks-figurinhas')>()),
  useFavoritasFigurinhas: () => h.favoritas,
  useRecentesFigurinhas: () => h.recentes,
}))

// O popover do Radix mede o conteúdo com ResizeObserver (o jsdom não tem).
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

beforeEach(() => {
  h.favoritas = { isPending: false, isError: false, data: [], refetch: vi.fn() }
  h.recentes = { isPending: false, isError: false, data: [], refetch: vi.fn() }
  h.toastErro.mockReset()
})

describe('aba Figurinhas', () => {
  it('favoritas e recentes: clicar envia pelo caminho do bucket', async () => {
    h.favoritas.data = [{ id: 'f1', midia_path: 'c/figurinhas/a.webp' }]
    h.recentes.data = [
      { id: 'm1', midia_path: 'c/cv/1.webp', chave: 'h1' },
      { id: 'm2', midia_path: 'c/cv/2.webp', chave: 'h2' },
    ]
    const aoEscolher = vi.fn()
    render(<PainelFigurinhas aoEscolher={aoEscolher} />)
    const favoritas = screen.getByRole('region', { name: 'Favoritas' })
    const recentes = screen.getByRole('region', { name: 'Recentes' })
    expect(favoritas.querySelectorAll('button')).toHaveLength(1)
    expect(recentes.querySelectorAll('button')).toHaveLength(2)
    await userEvent.click(recentes.querySelectorAll('button')[1]!)
    expect(aoEscolher).toHaveBeenCalledWith({ midiaPath: 'c/cv/2.webp' })
  })

  it('estados de vazio', () => {
    render(<PainelFigurinhas aoEscolher={vi.fn()} />)
    expect(screen.getByText(/Nenhuma favorita/)).toBeInTheDocument()
    expect(screen.getByText(/Nenhuma figurinha recebida/)).toBeInTheDocument()
  })

  it('carregando e erro (com "Tentar de novo")', async () => {
    h.favoritas = { isPending: true, isError: false, refetch: vi.fn() }
    h.recentes = { isPending: false, isError: true, refetch: vi.fn() }
    render(<PainelFigurinhas aoEscolher={vi.fn()} />)
    expect(screen.getByLabelText('Carregando favoritas')).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível carregar.')
    await userEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }))
    expect(h.recentes.refetch).toHaveBeenCalled()
  })

  it('"Criar figurinha": aceita PNG/JPG/WebP até 5 MB; recusa o resto com aviso', async () => {
    const aoEscolher = vi.fn()
    render(<PainelFigurinhas aoEscolher={aoEscolher} />)
    const input = screen.getByTestId('input-criar-figurinha') as HTMLInputElement
    const png = new File(['x'], 'a.png', { type: 'image/png' })
    await userEvent.upload(input, png)
    expect(aoEscolher).toHaveBeenCalledWith({ arquivo: png })

    const gif = new File(['x'], 'a.gif', { type: 'image/gif' })
    await userEvent.upload(input, gif, { applyAccept: false })
    expect(h.toastErro).toHaveBeenCalledWith('Use uma imagem PNG, JPG ou WebP.')

    const grande = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'g.png', { type: 'image/png' })
    await userEvent.upload(input, grande)
    expect(h.toastErro).toHaveBeenCalledWith('Imagem maior que 5 MB.')
    expect(aoEscolher).toHaveBeenCalledTimes(1)
  })

  it('o seletor de emoji ganha a aba "Figurinhas" só quando o envio de figurinha está ligado', async () => {
    const { unmount } = render(<SeletorEmoji aoEscolher={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Inserir emoji' }))
    expect(screen.queryByRole('tab', { name: 'Figurinhas' })).toBeNull()
    unmount()

    h.favoritas.data = [{ id: 'f1', midia_path: 'c/figurinhas/a.webp' }]
    const aoEscolherFigurinha = vi.fn()
    render(<SeletorEmoji aoEscolher={vi.fn()} aoEscolherFigurinha={aoEscolherFigurinha} />)
    await userEvent.click(screen.getByRole('button', { name: 'Inserir emoji' }))
    expect(screen.getByRole('tab', { name: 'Emoji' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(screen.getByRole('tab', { name: 'Figurinhas' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enviar figurinha' }))
    expect(aoEscolherFigurinha).toHaveBeenCalledWith({ midiaPath: 'c/figurinhas/a.webp' })
    await waitFor(() => expect(screen.queryByTestId('painel-figurinhas')).toBeNull())
  })
})

describe('regras das figurinhas', () => {
  it('recentes sem repetir o mesmo conteúdo, no máximo N', () => {
    const hash = (c: string) => c.repeat(64)
    const linhas = [
      { id: '1', midia_path: 'c/a/1.webp', dados: { hash: hash('a') } },
      { id: '2', midia_path: 'c/a/2.webp', dados: { hash: hash('a') } },
      { id: '3', midia_path: 'c/a/3.webp', dados: null },
      { id: '4', midia_path: null, dados: null },
      { id: '5', midia_path: 'c/a/5.webp', dados: { hash: hash('b') } },
    ]
    expect(deduplicarRecentes(linhas).map((r) => r.id)).toEqual(['1', '3', '5'])
    expect(deduplicarRecentes(linhas, 2).map((r) => r.id)).toEqual(['1', '3'])
  })

  it('caminho da favorita sai do hash da figurinha', () => {
    expect(caminhoFavoritaDe({ conta_id: 'c1', dados: { hash: 'f'.repeat(64) } })).toBe(`c1/figurinhas/${'f'.repeat(64)}.webp`)
    expect(caminhoFavoritaDe({ conta_id: 'c1', dados: null })).toBeNull()
  })

  it('envio: JSON com midiaPath (recente/favorita) ou multipart com o arquivo, e a citação', () => {
    expect(corpoEnvio({ tipo: 'figurinha', midiaPath: 'c/figurinhas/a.webp', respondeA: 'm9' })).toEqual({
      caminho: 'figurinha',
      corpo: { midiaPath: 'c/figurinhas/a.webp', respondeA: 'm9' },
    })
    const arquivo = new File(['x'], 'a.png', { type: 'image/png' })
    const { caminho, corpo } = corpoEnvio({ tipo: 'figurinha', arquivo })
    expect(caminho).toBe('figurinha')
    expect((corpo as FormData).get('arquivo')).toBeInstanceOf(File)
    expect((corpo as FormData).has('assinar')).toBe(false)
  })
})
