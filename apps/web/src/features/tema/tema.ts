/**
 * Tema claro/escuro. A escolha fica no navegador, por usuário (`atendy:tema:<usuarioId>`: `claro` | `escuro`;
 * ausente = segue o sistema), com um espelho em `atendy:tema:ultimo`, que o script inline do `index.html` lê
 * antes da primeira pintura (sem piscar branco). Ver `docs/plano-tema-escuro.md`.
 */

export type Preferencia = 'sistema' | 'claro' | 'escuro'
export type TemaEfetivo = 'claro' | 'escuro'

export const CHAVE_ULTIMO = 'atendy:tema:ultimo'
export const chaveTema = (usuarioId: string) => `atendy:tema:${usuarioId}`

/** Classe posta no `<html>` só durante a troca pelo switch: é ela que liga a transição de cor (index.css). */
export const CLASSE_TROCANDO = 'trocando-tema'
const DURACAO_TROCA_MS = 200

const CONSULTA_ESCURO = '(prefers-color-scheme: dark)'

function ler(chave: string): string | null {
  try {
    return localStorage.getItem(chave)
  } catch {
    return null
  }
}

function gravar(chave: string, valor: string | null) {
  try {
    if (valor === null) localStorage.removeItem(chave)
    else localStorage.setItem(chave, valor)
  } catch {
    // sem localStorage: vale só até recarregar
  }
}

const comoEscolha = (v: string | null): Preferencia => (v === 'claro' || v === 'escuro' ? v : 'sistema')

/** Preferência salva: do usuário, ou (sem usuário, ex.: tela de login) a última deste navegador. */
export function lerPreferencia(usuarioId: string | null | undefined): Preferencia {
  return comoEscolha(ler(usuarioId ? chaveTema(usuarioId) : CHAVE_ULTIMO))
}

export function sistemaEscuro(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(CONSULTA_ESCURO).matches
    : false
}

export function temaEfetivo(preferencia: Preferencia, escuroNoSistema: boolean): TemaEfetivo {
  if (preferencia !== 'sistema') return preferencia
  return escuroNoSistema ? 'escuro' : 'claro'
}

// Assinantes da preferência (mesma aba). Outras abas avisam pelo evento `storage`.
const ouvintes = new Set<() => void>()
const avisar = () => ouvintes.forEach((f) => f())

export function assinarPreferencia(f: () => void): () => void {
  ouvintes.add(f)
  const aoStorage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith('atendy:tema:')) f()
  }
  window.addEventListener('storage', aoStorage)
  return () => {
    ouvintes.delete(f)
    window.removeEventListener('storage', aoStorage)
  }
}

export function assinarSistema(f: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(CONSULTA_ESCURO)
  mq.addEventListener('change', f)
  return () => mq.removeEventListener('change', f)
}

/** Salva a escolha do usuário (`sistema` apaga) e o espelho lido pelo script do `index.html`. */
export function salvarPreferencia(usuarioId: string | null | undefined, preferencia: Preferencia) {
  const valor = preferencia === 'sistema' ? null : preferencia
  if (usuarioId) gravar(chaveTema(usuarioId), valor)
  gravar(CHAVE_ULTIMO, valor)
  avisar()
}

/** Espelha a preferência do usuário atual em `atendy:tema:ultimo` (só grava se mudou). */
export function espelharUltimo(preferencia: Preferencia) {
  const valor = preferencia === 'sistema' ? null : preferencia
  if (ler(CHAVE_ULTIMO) !== valor) gravar(CHAVE_ULTIMO, valor)
}

let timerTroca: ReturnType<typeof setTimeout> | undefined

/**
 * Põe ou tira a classe `dark` e o `color-scheme` no `<html>`. Com `animar`, liga por ~200 ms a classe que
 * faz a transição de cor (no carregamento e na troca do sistema a mudança é seca).
 */
export function aplicarTema(efetivo: TemaEfetivo, { animar = false }: { animar?: boolean } = {}) {
  const html = document.documentElement
  const escuro = efetivo === 'escuro'
  if (html.classList.contains('dark') === escuro && html.style.colorScheme === (escuro ? 'dark' : 'light')) return
  if (animar) {
    html.classList.add(CLASSE_TROCANDO)
    clearTimeout(timerTroca)
    timerTroca = setTimeout(() => html.classList.remove(CLASSE_TROCANDO), DURACAO_TROCA_MS)
  }
  html.classList.toggle('dark', escuro)
  html.style.colorScheme = escuro ? 'dark' : 'light'
}
