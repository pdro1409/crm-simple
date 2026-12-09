/**
 * Altura da área visível (`visualViewport`) em `--altura-visivel`, usada pelo `#root`.
 * Com o teclado do celular aberto, a área visível encolhe e o app inteiro encolhe junto: a caixa de
 * envio (e qualquer rodapé fixo) fica logo acima do teclado. Sem `visualViewport`, vale o `100dvh` do CSS.
 */
export function instalarAlturaVisivel(janela: Window = window): () => void {
  const vv = janela.visualViewport
  if (!vv) return () => {}
  const raiz = janela.document.documentElement
  let quadro = 0
  const aplicar = () => {
    quadro = 0
    raiz.style.setProperty('--altura-visivel', `${Math.round(vv.height)}px`)
    // iOS rola a página para mostrar o campo focado; com o app do tamanho da área visível, volta ao topo.
    if (vv.offsetTop > 0 && janela.scrollY > 0) janela.scrollTo(0, 0)
  }
  const agendar = () => {
    if (!quadro) quadro = janela.requestAnimationFrame(aplicar)
  }
  aplicar()
  vv.addEventListener('resize', agendar)
  vv.addEventListener('scroll', agendar)
  return () => {
    vv.removeEventListener('resize', agendar)
    vv.removeEventListener('scroll', agendar)
    if (quadro) janela.cancelAnimationFrame(quadro)
  }
}
