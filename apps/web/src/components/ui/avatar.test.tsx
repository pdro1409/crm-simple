import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Avatar } from './avatar'

describe('Avatar', () => {
  it('sem foto mostra as iniciais', () => {
    render(<Avatar nome="Maria Aparecida dos Santos Albuquerque" titulo="Maria" />)
    expect(screen.getByRole('img', { name: 'Maria' })).toHaveTextContent('MA')
  })

  it('com foto mostra a imagem e volta às iniciais se ela falhar', () => {
    const { container } = render(<Avatar nome="Rafael Tavares" src="https://example.test/foto.jpg" />)
    const img = container.querySelector('img')!
    expect(img).toHaveAttribute('src', 'https://example.test/foto.jpg')
    fireEvent.error(img)
    expect(container.querySelector('img')).toBeNull()
    expect(container).toHaveTextContent('RT')
  })
})
