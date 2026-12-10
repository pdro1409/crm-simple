import type { ReactNode } from 'react'

/**
 * Texto vindo do modelo (sugestão do copiloto, prévia do Melhorar): só *negrito* e _itálico_ do WhatsApp, sem transformar URL em link (texto do modelo não vira
 * link clicável na tela do atendente).
 */
export function negritoItalico(texto: string): ReactNode[] {
  return texto
    .split(/(\*[^*\n]+\*|_[^_\n]+_)/g)
    .filter(Boolean)
    .map((p, i) =>
      /^\*[^*\n]+\*$/.test(p) ? (
        <strong key={i}>{p.slice(1, -1)}</strong>
      ) : /^_[^_\n]+_$/.test(p) ? (
        <em key={i}>{p.slice(1, -1)}</em>
      ) : (
        p
      ),
    )
}
