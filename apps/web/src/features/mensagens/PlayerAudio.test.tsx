import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlayerAudio } from './PlayerAudio'
import { CHAVE_VELOCIDADE, velocidadeAudio } from './player-audio'

function definirPausado(el: HTMLMediaElement, pausado: boolean) {
  Object.defineProperty(el, 'paused', { value: pausado, configurable: true })
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    definirPausado(this, false)
    this.dispatchEvent(new Event('play'))
    return Promise.resolve()
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
    if (this.paused) return
    definirPausado(this, true)
    this.dispatchEvent(new Event('pause'))
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  velocidadeAudio.reiniciar()
})

/** Simula o `loadedmetadata` com a duração dada. */
function carregar(audio: HTMLAudioElement, duracao: number) {
  Object.defineProperty(audio, 'duration', { value: duracao, configurable: true })
  fireEvent.loadedMetadata(audio)
}

function montar(props: Partial<Parameters<typeof PlayerAudio>[0]> = {}) {
  const r = render(<PlayerAudio id="m1" src="https://storage.test/a.ogg" saida={false} erro={false} {...props} />)
  const audio = r.container.querySelector('audio')!
  return { ...r, audio }
}

describe('PlayerAudio', () => {
  it('carregando: play desabilitado até ter metadados; depois mostra a duração', () => {
    const { audio } = montar()
    expect(screen.getByRole('button', { name: 'Reproduzir áudio' })).toBeDisabled()
    expect(screen.getByRole('slider')).toHaveAttribute('aria-disabled', 'true')
    carregar(audio, 45)
    expect(screen.getByRole('button', { name: 'Reproduzir áudio' })).toBeEnabled()
    expect(screen.getByText('0:45')).toBeInTheDocument()
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', '0:00 de 0:45')
  })

  it('sem URL ainda: skeleton, sem elemento de áudio', () => {
    const { container } = render(<PlayerAudio id="m1" src={undefined} saida={false} erro={false} />)
    expect(container.querySelector('audio')).toBeNull()
    expect(screen.getByRole('button', { name: 'Reproduzir áudio' })).toBeDisabled()
  })

  it('play e pausa alternam o rótulo; ao terminar volta ao início com o play', async () => {
    const { audio } = montar()
    carregar(audio, 45)
    await userEvent.click(screen.getByRole('button', { name: 'Reproduzir áudio' }))
    expect(screen.getByRole('button', { name: 'Pausar áudio' })).toBeInTheDocument()
    audio.currentTime = 12
    fireEvent.timeUpdate(audio)
    expect(screen.getByText('0:12')).toBeInTheDocument()
    definirPausado(audio, true)
    fireEvent.ended(audio)
    expect(screen.getByRole('button', { name: 'Reproduzir áudio' })).toBeInTheDocument()
    expect(audio.currentTime).toBe(0)
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '0')
    expect(screen.getByText('0:45')).toBeInTheDocument()
  })

  it('contêiner ganha data-tocando ao tocar e perde ao pausar ou terminar', async () => {
    const { audio, container } = montar()
    const player = container.querySelector('.player-audio')!
    carregar(audio, 45)
    expect(player).not.toHaveAttribute('data-tocando')
    await userEvent.click(screen.getByRole('button', { name: 'Reproduzir áudio' }))
    expect(player).toHaveAttribute('data-tocando')
    await userEvent.click(screen.getByRole('button', { name: 'Pausar áudio' }))
    expect(player).not.toHaveAttribute('data-tocando')
    await userEvent.click(screen.getByRole('button', { name: 'Reproduzir áudio' }))
    expect(player).toHaveAttribute('data-tocando')
    definirPausado(audio, true)
    fireEvent.ended(audio)
    expect(player).not.toHaveAttribute('data-tocando')
  })

  it('marca uma única barra sob a posição atual', () => {
    const { audio } = montar()
    carregar(audio, 40)
    const onda = screen.getByRole('slider')
    audio.currentTime = 20
    fireEvent.timeUpdate(audio)
    const atuais = onda.querySelectorAll('[data-atual]')
    expect(atuais).toHaveLength(1)
    const barras = [...onda.querySelectorAll('.player-audio-barra')]
    expect(barras.indexOf(atuais[0]!)).toBe(Math.floor(barras.length / 2))
  })

  it('seek por clique na onda', () => {
    const { audio } = montar()
    carregar(audio, 40)
    const onda = screen.getByRole('slider')
    vi.spyOn(onda, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 200, top: 0, height: 32 } as DOMRect)
    fireEvent.pointerDown(onda, { clientX: 150, pointerId: 1 })
    fireEvent.pointerUp(onda, { pointerId: 1 })
    expect(audio.currentTime).toBe(10)
    expect(onda).toHaveAttribute('aria-valuenow', '10')
    expect(onda).toHaveAttribute('aria-valuetext', '0:10 de 0:40')
    expect(onda.querySelectorAll('[data-tocada]').length).toBeGreaterThan(0)
  })

  it('arrastar na onda continua o seek; soltar para de seguir o ponteiro', () => {
    const { audio } = montar()
    carregar(audio, 40)
    const onda = screen.getByRole('slider')
    vi.spyOn(onda, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 200, top: 0, height: 32 } as DOMRect)
    fireEvent.pointerDown(onda, { clientX: 20, pointerId: 1 })
    fireEvent.pointerMove(onda, { clientX: 100, pointerId: 1 })
    expect(audio.currentTime).toBe(20)
    fireEvent.pointerUp(onda, { pointerId: 1 })
    fireEvent.pointerMove(onda, { clientX: 180, pointerId: 1 })
    expect(audio.currentTime).toBe(20)
  })

  it('seek por teclado: setas avançam e recuam 5 s, Home e End vão às pontas', async () => {
    const { audio } = montar()
    carregar(audio, 45)
    const onda = screen.getByRole('slider')
    onda.focus()
    await userEvent.keyboard('{ArrowRight}{ArrowRight}')
    expect(audio.currentTime).toBe(10)
    expect(onda).toHaveAttribute('aria-valuetext', '0:10 de 0:45')
    await userEvent.keyboard('{ArrowLeft}')
    expect(audio.currentTime).toBe(5)
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(audio.currentTime).toBe(0)
    await userEvent.keyboard('{End}')
    expect(onda).toHaveAttribute('aria-valuenow', '45')
    await userEvent.keyboard('{Home}')
    expect(onda).toHaveAttribute('aria-valuenow', '0')
  })

  it('velocidade cicla 1× → 1,5× → 2× → 1×, salva e vale para todos os áudios', async () => {
    render(
      <>
        <PlayerAudio id="a" src="https://storage.test/a.ogg" saida={false} erro={false} />
        <PlayerAudio id="b" src="https://storage.test/b.ogg" saida erro={false} />
      </>,
    )
    const [a, b] = document.querySelectorAll('audio')
    const botoes = () => screen.getAllByRole('button', { name: /^Velocidade/ })
    expect(botoes().map((x) => x.textContent)).toEqual(['1×', '1×'])
    await userEvent.click(botoes()[0]!)
    expect(botoes().map((x) => x.textContent)).toEqual(['1,5×', '1,5×'])
    expect(a!.playbackRate).toBe(1.5)
    expect(b!.playbackRate).toBe(1.5)
    expect(localStorage.getItem(CHAVE_VELOCIDADE)).toBe('1.5')
    await userEvent.click(botoes()[1]!)
    expect(botoes()[0]).toHaveTextContent('2×')
    await userEvent.click(botoes()[0]!)
    expect(botoes()[0]).toHaveTextContent('1×')
    expect(localStorage.getItem(CHAVE_VELOCIDADE)).toBe('1')
  })

  it('lê a velocidade salva ao montar', () => {
    localStorage.setItem(CHAVE_VELOCIDADE, '2')
    velocidadeAudio.reiniciar()
    const { audio } = montar()
    expect(screen.getByRole('button', { name: 'Velocidade 2×' })).toBeInTheDocument()
    carregar(audio, 10)
    expect(audio.playbackRate).toBe(2)
  })

  it('só um toca por vez: dar play num pausa o outro', async () => {
    render(
      <>
        <PlayerAudio id="a" src="https://storage.test/a.ogg" saida={false} erro={false} />
        <PlayerAudio id="b" src="https://storage.test/b.ogg" saida erro={false} />
      </>,
    )
    const [a, b] = document.querySelectorAll('audio')
    definirPausado(a!, true)
    definirPausado(b!, true)
    carregar(a!, 10)
    carregar(b!, 20)
    const [playA, playB] = screen.getAllByRole('button', { name: 'Reproduzir áudio' })
    await userEvent.click(playA!)
    expect(a!.paused).toBe(false)
    await userEvent.click(playB!)
    expect(a!.paused).toBe(true)
    expect(b!.paused).toBe(false)
    expect(screen.getAllByRole('button', { name: 'Pausar áudio' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Reproduzir áudio' })).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Pausar áudio' }))
    expect(b!.paused).toBe(true)
  })

  it('erro: mostra a mensagem e o botão Baixar', async () => {
    const aoBaixar = vi.fn(async () => {})
    const { container } = render(<PlayerAudio id="m1" src={undefined} saida={false} erro aoBaixar={aoBaixar} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível tocar o áudio')
    expect(container.querySelector('audio')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Baixar' }))
    expect(aoBaixar).toHaveBeenCalledTimes(1)
  })

  it('falha do elemento avisa quem chama (para renovar a URL) e volta ao carregando', () => {
    const aoErro = vi.fn()
    const { audio } = montar({ aoErro })
    carregar(audio, 10)
    act(() => {
      fireEvent.error(audio)
    })
    expect(aoErro).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Reproduzir áudio' })).toBeDisabled()
  })

  it('placeholder determinístico quando não há forma de onda calculada', () => {
    const alturas = (id: string) => {
      const { container, unmount } = render(<PlayerAudio id={id} src={undefined} saida={false} erro={false} />)
      const h = [...container.querySelectorAll('[role="slider"] > span')].map((s) => (s as HTMLElement).style.height)
      unmount()
      return h
    }
    expect(alturas('x1')).toEqual(alturas('x1'))
    expect(alturas('x1')).not.toEqual(alturas('x2'))
  })

  it('recebido mostra o avatar do lead; enviado mostra o microfone', () => {
    const { container, rerender } = render(
      <PlayerAudio id="m1" src={undefined} saida={false} erro={false} autor={{ nome: 'Ana Souza', semente: 'l1' }} />,
    )
    expect(container).toHaveTextContent('AS')
    rerender(<PlayerAudio id="m1" src={undefined} saida erro={false} autor={{ nome: 'Ana Souza', semente: 'l1' }} />)
    expect(container).not.toHaveTextContent('AS')
  })
})
