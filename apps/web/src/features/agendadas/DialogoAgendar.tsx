import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { FileText, PenLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { AvisoErro, Campo, Input, Label } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { inserirNoCursor } from '../emoji/inserir-no-cursor'
import { SeletorEmoji } from '../emoji/SeletorEmoji'
import { formatarWhatsApp } from '../mensagens/formatar-whatsapp'
import {
  atalhosAgendamento,
  deCampoLocal,
  mensagemErroAgendar,
  paraCampoLocal,
  rotuloQuando,
  validarHorario,
} from './horario'

export type ValoresAgendamento = { texto: string; quando: Date; assinar: boolean }

/**
 * Dialog de agendar (ou editar um agendamento): atalhos de horário, data e hora livres, texto com emoji,
 * assinatura e prévia. Erros da API (422/409) aparecem dentro do dialog.
 */
export function DialogoAgendar({
  aberto,
  aoMudar,
  modo,
  inicial,
  anexo,
  nomeAssinatura,
  aoConfirmar,
  agora = () => new Date(),
}: {
  aberto: boolean
  aoMudar: (v: boolean) => void
  modo: 'criar' | 'editar'
  inicial: { texto: string; assinar: boolean; quando?: Date | null }
  /** Mídia anexada (nome e tipo). Áudio não tem texto nem assinatura. */
  anexo?: { nome: string; tipo: string } | null
  nomeAssinatura: string | null
  aoConfirmar: (v: ValoresAgendamento) => Promise<unknown>
  agora?: () => Date
}) {
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      <DialogContent titulo={modo === 'criar' ? 'Agendar mensagem' : 'Editar agendamento'} largura="md">
        {aberto ? (
          <Formulario
            modo={modo}
            inicial={inicial}
            anexo={anexo}
            nomeAssinatura={nomeAssinatura}
            aoConfirmar={aoConfirmar}
            aoFechar={() => aoMudar(false)}
            agora={agora}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function Formulario({
  modo,
  inicial,
  anexo,
  nomeAssinatura,
  aoConfirmar,
  aoFechar,
  agora,
}: {
  modo: 'criar' | 'editar'
  inicial: { texto: string; assinar: boolean; quando?: Date | null }
  anexo?: { nome: string; tipo: string } | null
  nomeAssinatura: string | null
  aoConfirmar: (v: ValoresAgendamento) => Promise<unknown>
  aoFechar: () => void
  agora: () => Date
}) {
  const [texto, setTexto] = useState(inicial.texto)
  const [assinar, setAssinar] = useState(inicial.assinar)
  const [campo, setCampo] = useState(paraCampoLocal(inicial.quando ?? null))
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [atalhos] = useState(() => atalhosAgendamento(agora()))
  const area = useRef<HTMLTextAreaElement>(null)
  const cursor = useRef<number | null>(null)
  const audio = anexo?.tipo === 'audio'
  const quando = deCampoLocal(campo)

  useLayoutEffect(() => {
    const el = area.current
    if (!el || cursor.current === null) return
    el.focus()
    el.setSelectionRange(cursor.current, cursor.current)
    cursor.current = null
  }, [texto])

  function inserirEmoji(e: string) {
    const r = inserirNoCursor(texto, area.current?.selectionStart, area.current?.selectionEnd, e)
    cursor.current = r.cursor
    setTexto(r.texto)
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const limpo = texto.trim()
    if (!anexo && !limpo) {
      setErro('Escreva a mensagem.')
      return
    }
    const problema = validarHorario(quando, agora())
    if (problema) {
      setErro(problema)
      return
    }
    setErro(null)
    setEnviando(true)
    try {
      await aoConfirmar({ texto: audio ? '' : limpo, quando: quando!, assinar: !audio && assinar })
      aoFechar()
    } catch (err) {
      setErro(mensagemErroAgendar(err))
    } finally {
      setEnviando(false)
    }
  }

  const assinou = !audio && assinar && nomeAssinatura

  return (
    <form onSubmit={(e) => void enviar(e)} noValidate className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-[13px] font-medium">Quando</legend>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Atalhos de horário">
          {atalhos.map((a) => {
            const ativo = paraCampoLocal(a.quando) === campo
            return (
              <button
                key={a.id}
                type="button"
                aria-pressed={ativo}
                onClick={() => {
                  setCampo(paraCampoLocal(a.quando))
                  setErro(null)
                }}
                className={cn(
                  'h-8 rounded-full border px-3 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco pointer-coarse:h-11',
                  ativo
                    ? 'border-primaria bg-primaria-suave text-primaria-texto'
                    : 'border-borda bg-superficie text-texto-2 hover:bg-hover hover:text-texto',
                )}
              >
                {a.rotulo}
              </button>
            )
          })}
        </div>
        <Campo rotulo="Data e hora" htmlFor="agendar-quando">
          <Input
            id="agendar-quando"
            type="datetime-local"
            value={campo}
            onChange={(e) => {
              setCampo(e.target.value)
              setErro(null)
            }}
          />
        </Campo>
        {quando && !validarHorario(quando, agora()) ? (
          <p className="text-xs text-texto-3">Envia {rotuloQuando(quando, agora())}.</p>
        ) : null}
      </fieldset>

      {audio ? null : (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="agendar-texto">{anexo ? 'Legenda' : 'Mensagem'}</Label>
            <SeletorEmoji aoEscolher={inserirEmoji} lado="bottom" alinhar="end" aoFecharFocar={() => area.current?.focus()} className="size-8" />
          </div>
          <textarea
            id="agendar-texto"
            ref={area}
            rows={3}
            value={texto}
            maxLength={anexo ? 1024 : 4096}
            onChange={(e) => setTexto(e.target.value)}
            className="min-h-20 w-full resize-y rounded-ui border border-borda bg-superficie px-3 py-2 text-sm shadow-ui pointer-coarse:text-base outline-none placeholder:text-texto-3 focus-visible:border-primaria focus-visible:ring-3 focus-visible:ring-primaria/15"
            placeholder={anexo ? 'Adicionar legenda' : 'Digite a mensagem'}
          />
          {nomeAssinatura ? (
            <label className="flex items-center gap-2 text-[13px] text-texto-2">
              <Checkbox checked={assinar} onCheckedChange={(v) => setAssinar(v === true)} aria-label={`Assinar como ${nomeAssinatura}`} />
              <PenLine className="size-3.5 text-texto-3" aria-hidden />
              Assinar como <strong className="font-semibold text-texto">{nomeAssinatura}</strong>
            </label>
          ) : null}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <p className="text-[13px] font-medium">Prévia</p>
        <div className="fundo-chat flex justify-end rounded-ui px-3 py-3">
          <div
            className="flex max-w-[85%] flex-col gap-1 rounded-ui bg-bolha-saida px-2 py-1.5 text-[14.2px] leading-[19px] shadow-bolha"
            data-testid="previa-agendada"
          >
            {anexo ? (
              <span className="flex items-center gap-2 rounded-[6px] bg-hover/70 px-2 py-1.5 text-[13px]">
                <FileText className="size-4 shrink-0 text-texto-3" aria-hidden />
                <span className="truncate">{anexo.nome}</span>
              </span>
            ) : null}
            {assinou ? <span className="text-[13px] font-semibold text-texto-2">{nomeAssinatura}:</span> : null}
            {texto.trim() ? (
              <div className="whitespace-pre-wrap break-words">{formatarWhatsApp(texto.trim())}</div>
            ) : !anexo ? (
              <span className="italic text-texto-3">Sem texto</span>
            ) : null}
          </div>
        </div>
      </div>

      <AvisoErro texto={erro} />

      <DialogRodape>
        <Button type="button" variant="secundaria" onClick={aoFechar}>
          Cancelar
        </Button>
        <Button type="submit" carregando={enviando}>
          {modo === 'criar' ? 'Agendar' : 'Salvar'}
        </Button>
      </DialogRodape>
    </form>
  )
}
