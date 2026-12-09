/**
 * Histórico local de desfazer (Ctrl/Cmd+Z). Guarda o estado de antes de cada mudança; mudanças seguidas
 * dentro da janela (arrastar um nó, digitar um texto) viram um passo só.
 */
export class Historico<T> {
  private pilha: T[] = []
  private ultimaMudanca = Number.NEGATIVE_INFINITY

  constructor(
    private readonly limite = 50,
    private readonly janelaMs = 600,
    private readonly agora: () => number = () => Date.now(),
  ) {}

  registrar(anterior: T) {
    const t = this.agora()
    if (t - this.ultimaMudanca > this.janelaMs) {
      this.pilha.push(anterior)
      if (this.pilha.length > this.limite) this.pilha.shift()
    }
    this.ultimaMudanca = t
  }

  desfazer(): T | undefined {
    this.ultimaMudanca = Number.NEGATIVE_INFINITY
    return this.pilha.pop()
  }

  get vazio(): boolean {
    return this.pilha.length === 0
  }

  limpar() {
    this.pilha = []
    this.ultimaMudanca = Number.NEGATIVE_INFINITY
  }
}
