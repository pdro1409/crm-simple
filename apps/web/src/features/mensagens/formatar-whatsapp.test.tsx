import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { formatarWhatsApp, hrefSeguro, LIMITE_FORMATACAO, textoSemMarcadores } from './formatar-whatsapp'

function html(texto: string) {
  const { container } = render(<div>{formatarWhatsApp(texto)}</div>)
  return container.firstElementChild as HTMLElement
}

describe('formatarWhatsApp: inline', () => {
  it('negrito, itálico e riscado', () => {
    const el = html('*forte* _leve_ ~fora~')
    expect(el.querySelector('strong')).toHaveTextContent('forte')
    expect(el.querySelector('em')).toHaveTextContent('leve')
    expect(el.querySelector('s')).toHaveTextContent('fora')
    expect(el).toHaveTextContent('forte leve fora')
    expect(el.textContent).not.toContain('*')
  })

  it('aninha formatos', () => {
    const el = html('*_os dois_*')
    expect(el.querySelector('strong > em')).toHaveTextContent('os dois')
  })

  it('exige fronteira de palavra', () => {
    expect(html('a*b*c').querySelector('strong')).toBeNull()
    expect(html('a*b*c').textContent).toBe('a*b*c')
    expect(html('nome_do_arquivo_final').querySelector('em')).toBeNull()
    expect(html('2*3*4').querySelector('strong')).toBeNull()
  })

  it('não formata com espaço colado no marcador', () => {
    expect(html('* nada*').querySelector('strong')).toBeNull()
    expect(html('*nada *').querySelector('strong')).toBeNull()
    expect(html('**').querySelector('strong')).toBeNull()
  })

  it('aceita pontuação em volta', () => {
    const el = html('(*ok*), _sim_!')
    expect(el.querySelector('strong')).toHaveTextContent('ok')
    expect(el.querySelector('em')).toHaveTextContent('sim')
  })

  it('código inline não formata o conteúdo', () => {
    const el = html('use `*isso*` aqui')
    const code = el.querySelector('code')
    expect(code).toHaveTextContent('*isso*')
    expect(el.querySelector('strong')).toBeNull()
  })
})

describe('formatarWhatsApp: monoespaçado', () => {
  it('``` em linha', () => {
    const el = html('rode ```npm *i*``` agora')
    expect(el.querySelector('code')).toHaveTextContent('npm *i*')
    expect(el.querySelector('strong')).toBeNull()
  })

  it('``` em bloco com várias linhas', () => {
    const el = html('antes\n```\nlinha 1\n_linha 2_\n```\ndepois')
    const code = el.querySelector('code')!
    expect(code.textContent).toBe('linha 1\n_linha 2_')
    expect(code.className).toContain('block')
    expect(el.querySelector('em')).toBeNull()
    expect(el.textContent).toBe('antes' + 'linha 1\n_linha 2_' + 'depois')
  })
})

describe('formatarWhatsApp: blocos de linha', () => {
  it('mantém as quebras de linha', () => {
    expect(html('um\ndois\n\ntrês').textContent).toBe('um\ndois\n\ntrês')
  })

  it('citação', () => {
    const el = html('> disse isso\n> e *aquilo*\nresposta')
    const q = el.querySelector('blockquote')!
    expect(q.textContent).toBe('disse isso\ne aquilo')
    expect(q.querySelector('strong')).toHaveTextContent('aquilo')
    expect(el).toHaveTextContent('resposta')
  })

  it('lista com - e *', () => {
    const el = html('itens:\n- arroz\n* *feijão*')
    const itens = el.querySelectorAll('ul > li')
    expect(itens).toHaveLength(2)
    expect(itens[0]).toHaveTextContent('arroz')
    expect(itens[1]!.querySelector('strong')).toHaveTextContent('feijão')
  })

  it('lista numerada mantém o número inicial', () => {
    const el = html('3. três\n4. quatro')
    const ol = el.querySelector('ol')!
    expect(ol).toHaveAttribute('start', '3')
    expect(ol.querySelectorAll('li')).toHaveLength(2)
  })

  it('"*negrito*" no começo da linha não é lista', () => {
    const el = html('*negrito* no começo')
    expect(el.querySelector('ul')).toBeNull()
    expect(el.querySelector('strong')).toHaveTextContent('negrito')
  })
})

describe('formatarWhatsApp: links', () => {
  it('http(s) e www viram links seguros', () => {
    const el = html('veja https://exemplo.com/a?b=1 e www.site.com.br.')
    const links = el.querySelectorAll('a')
    expect(links).toHaveLength(2)
    expect(links[0]).toHaveAttribute('href', 'https://exemplo.com/a?b=1')
    expect(links[1]).toHaveAttribute('href', 'https://www.site.com.br/')
    expect(links[1]).toHaveTextContent('www.site.com.br')
    for (const a of links) {
      expect(a).toHaveAttribute('target', '_blank')
      expect(a).toHaveAttribute('rel', 'noopener noreferrer')
    }
    expect(el.textContent?.endsWith('.')).toBe(true)
  })

  it('não quebra link com _ ou * no endereço', () => {
    const el = html('https://site.com/a_b_c*d*')
    expect(el.querySelector('a')).toHaveAttribute('href', 'https://site.com/a_b_c*d')
    expect(el.querySelector('em')).toBeNull()
  })

  it('não formata link dentro de monoespaçado', () => {
    expect(html('```https://site.com```').querySelector('a')).toBeNull()
  })
})

describe('formatarWhatsApp: segurança', () => {
  it('<script> vira texto', () => {
    const el = html('<script>alert(1)</script> *oi*')
    expect(el.querySelector('script')).toBeNull()
    expect(el.textContent).toContain('<script>alert(1)</script>')
  })

  it('HTML vira texto', () => {
    const el = html('<img src=x onerror=alert(1)><b>x</b>')
    expect(el.querySelector('img')).toBeNull()
    expect(el.querySelector('b')).toBeNull()
  })

  it('javascript: não vira link', () => {
    const el = html('javascript:alert(1) e JavaScript://x.com')
    expect(el.querySelector('a')).toBeNull()
  })

  it('hrefSeguro só aceita http e https', () => {
    expect(hrefSeguro('javascript:alert(1)')).toBeNull()
    expect(hrefSeguro('data:text/html,oi')).toBeNull()
    expect(hrefSeguro('www.site.com')).toBe('https://www.site.com/')
    expect(hrefSeguro('http://a.com')).toBe('http://a.com/')
  })

  it('vazio devolve nada', () => {
    expect(formatarWhatsApp('')).toEqual([])
    expect(formatarWhatsApp(null)).toEqual([])
  })
})

describe('formatarWhatsApp: desempenho', () => {
  it('65 mil caracteres de "*a " (marcadores sem par) em menos de 50 ms, sem o limite', () => {
    const texto = '*a '.repeat(65_000 / 3)
    formatarWhatsApp('*aquece*') // compila regex e JIT fora da medida
    const t0 = performance.now()
    const nos = formatarWhatsApp(texto, { limite: Infinity })
    const ms = performance.now() - t0
    expect(ms).toBeLessThan(50)
    const { container } = render(<div>{nos}</div>)
    expect(container.querySelector('strong')).toBeNull()
    expect(container.textContent).toBe(texto)
  })

  it('outros padrões patológicos também ficam lineares (folga maior: criam milhares de elementos)', () => {
    for (const texto of [
      '_a '.repeat(20_000),
      '`a '.repeat(20_000),
      'http://x '.repeat(8_000).replaceAll(' ', '/'),
      'h h '.repeat(15_000),
    ]) {
      formatarWhatsApp(texto.slice(0, 3000), { limite: Infinity })
      const t0 = performance.now()
      formatarWhatsApp(texto, { limite: Infinity })
      expect(performance.now() - t0).toBeLessThan(150)
    }
  })

  it(`acima de ${LIMITE_FORMATACAO} caracteres vai como texto puro, com as quebras de linha`, () => {
    const texto = `*negrito*\n${'x'.repeat(LIMITE_FORMATACAO)}`
    expect(formatarWhatsApp(texto)).toEqual([texto])
    const el = html(texto)
    expect(el.querySelector('strong')).toBeNull()
    expect(el.textContent).toBe(texto)
  })
})

describe('textoSemMarcadores (prévias)', () => {
  it('tira os marcadores e mantém o texto', () => {
    expect(textoSemMarcadores('*frete é grátis*')).toBe('frete é grátis')
    expect(textoSemMarcadores('_leve_ ~fora~ `cod` ```mono```')).toBe('leve fora cod mono')
    expect(textoSemMarcadores('*_os dois_* e www.exemplo.com')).toBe('os dois e www.exemplo.com')
  })

  it('não mexe no que não é marcador', () => {
    expect(textoSemMarcadores('a*b*c 2*3')).toBe('a*b*c 2*3')
    expect(textoSemMarcadores('📷 *Foto* nova')).toBe('📷 Foto nova')
    expect(textoSemMarcadores(null)).toBe('')
  })
})
