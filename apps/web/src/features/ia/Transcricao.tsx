import { useState } from 'react'
import { AlertCircle, Loader2 } from 'lucide-react'
import type { Mensagem } from '@/lib/tipos'
import { cn } from '@/lib/utils'

/** Acima disto a transcrição aparece recolhida, com "Ver tudo". */
const LIMITE_RECOLHIDA = 280
/** 'pendente' há mais que isto (pela hora da mensagem): a tarefa de fundo se perdeu; aparece como erro. */
export const PENDENTE_VENCIDA_MS = 5 * 60_000

/**
 * Transcrição do áudio recebido, abaixo do player. Sem status (IA não configurada ou áudio enviado): nada aparece.
 * Atualiza sozinha pelo Realtime de `mensagens` (UPDATE).
 */
export function Transcricao({ m }: { m: Pick<Mensagem, 'transcricao' | 'transcricao_status' | 'criado_em'> }) {
  const [aberta, setAberta] = useState(false)
  // Hora da montagem: basta para o caso (aba aberta depois de a tarefa de fundo se perder).
  // Decisão (revisão): se a transcrição demorar mais de 5 min de verdade, ela aparece como erro até a mensagem ser
  // remontada; quando a gravação 'pronta' chega pelo Realtime, o status muda e o texto aparece normalmente.
  const [agora] = useState(() => Date.now())
  const vencida = m.transcricao_status === 'pendente' && agora - new Date(m.criado_em).getTime() > PENDENTE_VENCIDA_MS
  const status = vencida ? 'erro' : m.transcricao_status
  if (!status) return null

  const corpo =
    status === 'pendente' ? (
      <span role="status" className="inline-flex items-center gap-1.5 text-bolha-meta">
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
        Transcrevendo…
      </span>
    ) : status === 'erro' ? (
      <span className="inline-flex items-center gap-1.5 text-bolha-meta">
        <AlertCircle className="size-3.5 shrink-0" aria-hidden />
        Não foi possível transcrever o áudio.
      </span>
    ) : status === 'limite' ? (
      <span className="inline-flex items-center gap-1.5 text-bolha-meta">
        <AlertCircle className="size-3.5 shrink-0" aria-hidden />
        Não transcrito: limite diário de transcrições atingido. Volta amanhã.
      </span>
    ) : !m.transcricao ? (
      <span className="italic text-bolha-meta">Sem fala reconhecida.</span>
    ) : (
      <>
        <span className={cn('whitespace-pre-wrap break-words', !aberta && m.transcricao.length > LIMITE_RECOLHIDA && 'line-clamp-4')}>
          {m.transcricao}
        </span>
        {m.transcricao.length > LIMITE_RECOLHIDA ? (
          <button
            type="button"
            onClick={() => setAberta((v) => !v)}
            aria-expanded={aberta}
            className="mt-0.5 block text-xs font-medium text-primaria-texto hover:underline"
          >
            {aberta ? 'Ver menos' : 'Ver tudo'}
          </button>
        ) : null}
      </>
    )

  return (
    <div className="mt-1.5 w-[272px] max-w-full border-t border-borda/70 px-1 pt-1.5 text-[13px] leading-[18px] text-texto">
      <p className="mb-0.5 text-[11px] font-medium uppercase tracking-[0.06em] text-bolha-meta">Transcrição</p>
      {corpo}
    </div>
  )
}
