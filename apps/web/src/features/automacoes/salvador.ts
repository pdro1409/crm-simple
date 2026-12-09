import { ApiError } from '@/lib/api'
import type { Grafo, OpcoesSaida, Reentrada } from './tipos'

/** O que o editor salva no rascunho (o nome fica na automação e não conta para o conflito). */
export type Documento = { nome: string; grafo: Grafo; reentrada: Reentrada; saida: OpcoesSaida }

/** O nome só vai quando mudou: assim o autosave não desfaz a renomeação feita por outra pessoa. */
export type CorpoSalvar = Omit<Documento, 'nome'> & { nome?: string; baseAtualizadoEm: string; forcar?: boolean }

export type EstadoSalvamento =
  | { tipo: 'ocioso' }
  | { tipo: 'pendente' }
  | { tipo: 'salvando' }
  | { tipo: 'salvo'; em: Date }
  | { tipo: 'erro'; mensagem: string }
  | { tipo: 'offline' }
  | { tipo: 'conflito'; nome: string | null }
  | { tipo: 'nao_encontrada' }

type Opcoes = {
  /** `automacao_rascunhos.atualizado_em` exatamente como veio (sem reformatar: os microssegundos importam). */
  base: string
  /** Documento como está salvo no servidor. */
  salvo: Documento
  /** PATCH /api/automacoes/:id. Devolve o `atualizadoEm` novo (a próxima base). */
  enviar: (corpo: CorpoSalvar) => Promise<{ atualizadoEm: string }>
  aoMudar: (estado: EstadoSalvamento) => void
  /** Espera depois da última alteração (debounce). */
  espera?: number
  online?: () => boolean
  agora?: () => Date
  /** Primeira espera antes de tentar de novo depois de uma falha passageira (dobra a cada falha, até 1 min). */
  esperaNovaTentativa?: number
}

export const ESPERA_AUTOSAVE = 800
const ESPERA_NOVA_TENTATIVA = 2000
const ESPERA_NOVA_TENTATIVA_MAX = 60_000

export function serializar(doc: Documento): string {
  return JSON.stringify(doc)
}

/**
 * Autosave do rascunho com debounce e detecção de conflito.
 * Cada envio leva a base (o `atualizado_em` que o editor conhece) e, no sucesso, a base passa a ser o
 * `atualizadoEm` da resposta. 409 `rascunho_alterado` para o autosave até o editor escolher
 * "Recarregar" (`redefinir`) ou "Manter o meu" (`salvar(true)`).
 * Falha passageira (rede com o navegador online, 5xx) vira "Não salvo · Tentar de novo" e tenta sozinho de novo
 * com espera crescente. `pausar()` segura o autosave (durante a publicação) sem perder o que foi editado.
 */
export class Salvador {
  private opcoes: Required<Omit<Opcoes, 'base' | 'salvo'>>
  private _base: string
  private salvo: Documento
  private salvoSerial: string
  private atual: Documento
  private timer: ReturnType<typeof setTimeout> | null = null
  private emVoo: Promise<void> | null = null
  private _estado: EstadoSalvamento = { tipo: 'ocioso' }
  private destruido = false
  private pausado = false
  private falhas = 0
  /** Uma nova tentativa venceu durante a pausa: roda ao retomar. */
  private adiado = false
  /** Editor fechado: nada de agendar (nem nova tentativa). */
  private encerrado = false
  /** A pessoa confirmou "Sair sem salvar": nada mais é enviado. */
  private descartado = false
  /** Editor fechou com um envio em voo: ao terminar, manda o que mudou nesse meio tempo (uma vez). */
  private envioFinalPendente = false
  /** As novas tentativas repetem o "Manter o meu" (forcar) até um envio dar certo. */
  private forcarAoRepetir = false

  constructor(opcoes: Opcoes) {
    this.opcoes = {
      espera: ESPERA_AUTOSAVE,
      online: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
      agora: () => new Date(),
      esperaNovaTentativa: ESPERA_NOVA_TENTATIVA,
      ...opcoes,
    }
    this._base = opcoes.base
    this.atual = opcoes.salvo
    this.salvo = opcoes.salvo
    this.salvoSerial = serializar(opcoes.salvo)
  }

  get estado(): EstadoSalvamento {
    return this._estado
  }

  get base(): string {
    return this._base
  }

  /** O documento que o editor tem agora (pode ter mudanças ainda não salvas). */
  get documentoAtual(): Documento {
    return this.atual
  }

  /** O documento que o servidor tem (o último salvo com sucesso). */
  get documentoSalvo(): Documento {
    return this.salvo
  }

  /** Há alteração que o servidor ainda não tem. */
  get sujo(): boolean {
    return serializar(this.atual) !== this.salvoSerial
  }

  get bloqueado(): boolean {
    return this._estado.tipo === 'conflito' || this._estado.tipo === 'nao_encontrada'
  }

  private definir(estado: EstadoSalvamento) {
    this._estado = estado
    if (!this.destruido) this.opcoes.aoMudar(estado)
  }

  private limparTimer() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private marcarSalvo(doc: Documento) {
    this.salvo = doc
    this.salvoSerial = serializar(doc)
  }

  /** Agenda um salvamento. Pausado, só guarda: `retomar()` agenda de novo. */
  private agendar(espera: number) {
    this.limparTimer()
    if (this.encerrado) return
    this.timer = setTimeout(() => {
      this.timer = null
      if (this.encerrado) return
      if (this.pausado) {
        this.adiado = true
        return
      }
      void this.salvar(this.forcarAoRepetir)
    }, espera)
  }

  /** O editor mudou o documento. Agenda o salvamento (ou volta ao estado anterior se ficou igual ao salvo). */
  atualizar(doc: Documento) {
    this.atual = doc
    if (this.bloqueado) return
    if (!this.sujo) {
      this.limparTimer()
      if (this._estado.tipo === 'pendente' || this._estado.tipo === 'offline' || this._estado.tipo === 'erro')
        this.definir({ tipo: 'ocioso' })
      return
    }
    if (this.emVoo) {
      return
    }
    if (!this.opcoes.online()) {
      this.limparTimer()
      this.definir({ tipo: 'offline' })
      return
    }
    this.definir({ tipo: 'pendente' })
    if (this.pausado) {
      this.limparTimer()
      return
    }
    this.agendar(this.opcoes.espera)
  }

  /**
   * Segura o autosave (ex.: enquanto publica). As alterações continuam guardadas. Uma nova tentativa já agendada
   * (depois de erro) continua contando; se vencer durante a pausa, roda ao retomar.
   */
  pausar() {
    this.pausado = true
    if (this._estado.tipo !== 'erro') this.limparTimer()
  }

  /** Solta o autosave: se há alteração pendente, salva depois da espera normal. */
  retomar() {
    this.pausado = false
    if (this.encerrado) return
    // Erro ou sem conexão: mantém o estado e a espera crescente que já estava valendo.
    if (this._estado.tipo === 'erro' || this._estado.tipo === 'offline') {
      if (this.adiado) {
        this.adiado = false
        void this.salvar(this.forcarAoRepetir)
      } else if (this._estado.tipo === 'offline' && this.opcoes.online() && this.sujo) {
        // A rede voltou durante a pausa (o aviso de "online" pode ter passado enquanto o autosave esperava).
        void this.salvar(this.forcarAoRepetir)
      }
      return
    }
    this.adiado = false
    if (this.bloqueado || this.emVoo || !this.sujo) return
    if (!this.opcoes.online()) {
      this.definir({ tipo: 'offline' })
      return
    }
    this.definir({ tipo: 'pendente' })
    this.agendar(this.opcoes.espera)
  }

  /** "Tentar de novo": repete o último pedido (com `forcar` se era o "Manter o meu"). */
  tentarDeNovo(): Promise<void> {
    return this.salvar(this.forcarAoRepetir)
  }

  /** Salva já. `forcar` sobrescreve o rascunho de outra pessoa ("Manter o meu"). */
  salvar(forcar = false): Promise<void> {
    this.limparTimer()
    if (this.destruido || this.descartado) return Promise.resolve()
    if (this.emVoo) {
      return this.emVoo
    }
    if (!forcar && this._estado.tipo === 'nao_encontrada') return Promise.resolve()
    if (!this.opcoes.online()) {
      this.definir({ tipo: 'offline' })
      return Promise.resolve()
    }
    const enviado = this.atual
    const serial = serializar(enviado)
    if (!forcar && serial === this.salvoSerial) {
      if (this._estado.tipo !== 'salvo') this.definir({ tipo: 'ocioso' })
      return Promise.resolve()
    }
    this.definir({ tipo: 'salvando' })
    this.emVoo = (async () => {
      try {
        const { nome, ...resto } = enviado
        const r = await this.opcoes.enviar({
          ...resto,
          ...(nome !== this.salvo.nome ? { nome } : {}),
          baseAtualizadoEm: this._base,
          ...(forcar ? { forcar: true } : {}),
        })
        this._base = r.atualizadoEm
        this.marcarSalvo(enviado)
        this.falhas = 0
        this.forcarAoRepetir = false
        this.emVoo = null
        if (this.encerrado) {
          // Editor já fechado: o que mudou durante o envio vai num último envio, sem novas tentativas.
          if (this.envioFinalPendente && this.sujo && !this.descartado) {
            this.envioFinalPendente = false
            void this.salvar()
          } else {
            this.envioFinalPendente = false
          }
          return
        }
        if (this.sujo) {
          // Mudou durante o envio: salva de novo depois da espera normal (o debounce continua valendo).
          this.definir({ tipo: 'pendente' })
          if (!this.pausado && !this.encerrado) this.agendar(this.opcoes.espera)
        } else {
          this.definir({ tipo: 'salvo', em: this.opcoes.agora() })
        }
      } catch (e) {
        this.emVoo = null
        const estado = estadoDoErro(e, this.opcoes.online())
        this.definir(estado)
        this.envioFinalPendente = false
        if (estado.tipo === 'erro' || estado.tipo === 'offline') this.forcarAoRepetir = forcar
        if (estado.tipo === 'erro' && falhaPassageira(e) && !this.encerrado) {
          // Rede caiu com o navegador "online", 503, timeout: tenta sozinho de novo, cada vez esperando mais.
          const espera = Math.min(this.opcoes.esperaNovaTentativa * 2 ** this.falhas, ESPERA_NOVA_TENTATIVA_MAX)
          this.falhas += 1
          this.agendar(espera)
        }
      }
    })()
    return this.emVoo
  }

  /** Espera salvar o que falta (antes de publicar ou sair). `true` = nada pendente. */
  async descarregar(): Promise<boolean> {
    let tentouDeNovo = false
    for (let i = 0; i < 5; i++) {
      if (this.emVoo) await this.emVoo
      if (this.bloqueado) return !this.sujo
      if (this._estado.tipo === 'erro' || this._estado.tipo === 'offline') {
        // Uma tentativa a mais na hora, se o navegador diz que há rede (o "offline" pode ter sido um 503).
        if (tentouDeNovo || !this.opcoes.online()) return !this.sujo
        tentouDeNovo = true
      }
      if (!this.sujo) return true
      await this.salvar(this.forcarAoRepetir)
    }
    return !this.sujo
  }

  /** A rede voltou: salva o que ficou pendente. */
  voltouOnline() {
    if (this._estado.tipo === 'offline') {
      if (this.sujo) {
        if (!this.pausado) void this.salvar(this.forcarAoRepetir)
      } else this.definir({ tipo: 'ocioso' })
    }
  }

  /** Novo ponto de partida (recarregou do servidor). */
  redefinir(base: string, salvo: Documento) {
    this.limparTimer()
    this.falhas = 0
    this.forcarAoRepetir = false
    this._base = base
    this.atual = salvo
    this.marcarSalvo(salvo)
    this.definir({ tipo: 'ocioso' })
  }

  /**
   * O servidor tem `salvo` com essa base (ex.: o que a publicação gravou, com as configs normalizadas), sem mexer
   * no que é local: se o editor mudou algo durante a publicação, continua sujo e salva com a base nova.
   */
  confirmarBase(base: string, salvo: Documento, atual?: Documento) {
    this._base = base
    this.marcarSalvo(salvo)
    if (atual) this.atual = atual
    if (this.bloqueado) return
    if (this.sujo) {
      if (this._estado.tipo !== 'salvando') this.definir({ tipo: 'pendente' })
    } else if (this._estado.tipo !== 'salvando') {
      this.definir({ tipo: 'salvo', em: this.opcoes.agora() })
    }
  }

  /**
   * Outra pessoa renomeou o fluxo. Se o nome não tem edição local pendente, passa a valer o do servidor
   * (devolve `true` e o editor mostra o nome novo); senão, mantém o local, que será salvo.
   */
  nomeDoServidor(nome: string): boolean {
    if (nome === this.salvo.nome) return false
    if (this.atual.nome !== this.salvo.nome) return false
    this.marcarSalvo({ ...this.salvo, nome })
    this.atual = { ...this.atual, nome }
    return true
  }

  /** A publicação recebeu 409: mesmo tratamento do autosave. */
  marcarConflito(nome: string | null) {
    this.limparTimer()
    this.definir({ tipo: 'conflito', nome })
  }

  marcarNaoEncontrada() {
    this.limparTimer()
    this.definir({ tipo: 'nao_encontrada' })
  }

  /**
   * O editor fechou: no máximo um envio final do que ficou na espera, sem agendar nada depois (nem nova
   * tentativa). Depois de "Sair sem salvar" (`descartar`), não envia nada.
   */
  encerrar() {
    this.encerrado = true
    this.limparTimer()
    this.adiado = false
    if (this.descartado || this.bloqueado) return
    if (this.emVoo) {
      this.envioFinalPendente = true
      return
    }
    if (!this.sujo) return
    void this.salvar()
  }

  /** O editor voltou a montar (StrictMode remonta em dev): o autosave volta a valer. */
  reabrir() {
    if (this.descartado || this.destruido) return
    this.encerrado = false
    this.envioFinalPendente = false
  }

  /** "Sair sem salvar": esquece o que não foi salvo e não envia mais nada. */
  descartar() {
    this.descartado = true
    this.encerrado = true
    this.adiado = false
    this.limparTimer()
  }

  destruir() {
    this.destruido = true
    this.limparTimer()
  }
}

/** Erro que pode passar sozinho: rede (status 0), 5xx, 408 e 429. */
export function falhaPassageira(e: unknown): boolean {
  if (!(e instanceof ApiError)) return false
  return e.status === 0 || e.status >= 500 || e.status === 408 || e.status === 429
}

/**
 * Estado do autosave depois de uma falha. Erro de rede só é "Sem conexão" quando o navegador também está
 * offline; com o navegador online (servidor fora, 503 sem CORS, timeout) é "Não salvo · Tentar de novo".
 */
export function estadoDoErro(e: unknown, online = true): EstadoSalvamento {
  if (e instanceof ApiError) {
    if (e.status === 409 && e.codigo === 'rascunho_alterado') return { tipo: 'conflito', nome: nomeDoConflito(e) }
    if (e.status === 404) return { tipo: 'nao_encontrada' }
    if (e.status === 0) return online ? { tipo: 'erro', mensagem: 'Sem resposta do servidor.' } : { tipo: 'offline' }
    return { tipo: 'erro', mensagem: e.message }
  }
  return { tipo: 'erro', mensagem: e instanceof Error && e.message ? e.message : 'Não foi possível salvar.' }
}

export function nomeDoConflito(e: ApiError): string | null {
  const por = e.dados.atualizadoPor as { nome?: string | null } | null | undefined
  return por?.nome ?? null
}
