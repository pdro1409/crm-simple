import { useId, useState } from 'react'
import { CalendarClock, CalendarDays, Clock, Infinity as SemFim, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { atalhosAgendamento, deCampoLocal, paraCampoLocal, rotuloQuando, validarHorario } from '../agendadas/horario'

const ICONE_ATALHO = { hora: Clock, amanha: Sun, segunda: CalendarClock } as const

const CLASSE_OPCAO =
  'flex h-9 w-full items-center gap-2 rounded-[6px] px-2 text-left text-sm text-texto hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco disabled:opacity-50 pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-texto-3'

/**
 * Prazo da espera: "Sem prazo", os atalhos do agendamento ("Daqui a 1 hora", "Amanhã às 9h", "Segunda às 9h") e
 * "Escolher data…" com data e hora. `aoEscolher(null)` = sem prazo.
 */
export function ConteudoEspera({
  aoEscolher,
  enviando = false,
  agora = new Date(),
}: {
  aoEscolher: (ate: Date | null) => void
  enviando?: boolean
  agora?: Date
}) {
  const id = useId()
  const [escolhendo, setEscolhendo] = useState(false)
  const [campo, setCampo] = useState(() => paraCampoLocal(atalhosAgendamento(agora)[1]!.quando))
  const [erro, setErro] = useState<string | null>(null)

  function confirmar() {
    const quando = deCampoLocal(campo)
    const problema = validarHorario(quando, new Date())
    if (problema) {
      setErro(problema)
      return
    }
    aoEscolher(quando)
  }

  return (
    <div className="flex flex-col p-1" role="group" aria-label="Colocar em espera">
      <p className="px-2 pb-1 pt-1.5 text-xs font-semibold text-texto-3">Em espera até</p>
      <button type="button" className={CLASSE_OPCAO} disabled={enviando} onClick={() => aoEscolher(null)}>
        <SemFim aria-hidden /> Sem prazo
      </button>
      {atalhosAgendamento(agora).map((a) => {
        const Icone = ICONE_ATALHO[a.id]
        return (
          <button key={a.id} type="button" className={CLASSE_OPCAO} disabled={enviando} onClick={() => aoEscolher(a.quando)}>
            <Icone aria-hidden />
            <span className="flex-1">{a.rotulo}</span>
            <span className="text-xs tabular-nums text-texto-3">{rotuloQuando(a.quando, agora)}</span>
          </button>
        )
      })}
      {escolhendo ? (
        <div className="mt-1 flex flex-col gap-2 border-t border-borda px-2 pb-1 pt-2">
          <label htmlFor={`${id}-quando`} className="text-xs font-medium text-texto-2">
            Data e hora
          </label>
          <Input
            id={`${id}-quando`}
            type="datetime-local"
            value={campo}
            onChange={(e) => {
              setCampo(e.target.value)
              setErro(null)
            }}
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? `${id}-erro` : undefined}
            className="text-[13px]"
          />
          {erro ? (
            <p id={`${id}-erro`} className="text-xs text-perigo-texto">
              {erro}
            </p>
          ) : null}
          <Button tamanho="sm" carregando={enviando} onClick={confirmar}>
            Colocar em espera
          </Button>
        </div>
      ) : (
        <button type="button" className={CLASSE_OPCAO} disabled={enviando} onClick={() => setEscolhendo(true)}>
          <CalendarDays aria-hidden /> Escolher data…
        </button>
      )}
    </div>
  )
}
