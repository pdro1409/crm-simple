import { useState } from 'react'
import { AlertCircle, CalendarClock, ChevronDown, FileText, Pencil, SendHorizontal, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import type { MensagemAgendada } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { pode as podeChave, useEuObrigatorio } from '../auth/sessao'
import { useMapaMembros } from '../config/hooks'
import { useAssinar } from '../perfil/hooks'
import { DialogoAgendar } from './DialogoAgendar'
import { agendadaVisivel, mensagemErroAgendar, ordenarAgendadas, resumoAgendadas, rotuloQuando } from './horario'
import {
  useAgendadas,
  useCancelarAgendada,
  useEditarAgendada,
  useEnviarAgora,
  useReenviarMensagemAgendada,
} from './hooks'

/** Falhas dispensadas nesta sessão (a API não apaga agendadas; a falha some da faixa). */
const dispensadas = new Set<string>()

/**
 * Faixa no topo do chat: "N mensagens agendadas · próxima amanhã 09:00". Abre a lista com editar,
 * cancelar, "Enviar agora" e, nas que falharam, o motivo e "Tentar de novo".
 */
export function FaixaAgendadas({ conversaId, agora = () => new Date() }: { conversaId: string; agora?: () => Date }) {
  const consulta = useAgendadas(conversaId)
  const [aberta, setAberta] = useState(false)
  const [, setVersao] = useState(0)
  const momento = agora()
  const lista = ordenarAgendadas(
    (consulta.data ?? []).filter((a) => agendadaVisivel(a, momento) && !dispensadas.has(a.id)),
  )
  const resumo = resumoAgendadas(lista, momento)
  if (!resumo) return null
  const temFalha = lista.some((a) => a.status === 'falhou')

  return (
    <div className="border-b border-borda bg-superficie">
      <button
        type="button"
        aria-expanded={aberta}
        aria-controls={`agendadas-${conversaId}`}
        onClick={() => setAberta((v) => !v)}
        className={cn(
          'flex min-h-9 w-full items-center gap-2 px-4 py-1.5 text-left text-[13px] hover:bg-superficie-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco',
          temFalha ? 'text-perigo-texto' : 'text-primaria-texto',
        )}
      >
        {temFalha ? <AlertCircle className="size-4 shrink-0 text-perigo" aria-hidden /> : <CalendarClock className="size-4 shrink-0" aria-hidden />}
        <span className="min-w-0 flex-1 truncate font-medium">{resumo}</span>
        <ChevronDown aria-hidden className={cn('size-4 shrink-0 text-texto-3', aberta && 'rotate-180')} />
      </button>
      {aberta ? (
        <ul id={`agendadas-${conversaId}`} className="max-h-72 divide-y divide-borda overflow-y-auto border-t border-borda">
          {lista.map((a) => (
            <ItemAgendada
              key={a.id}
              agendada={a}
              conversaId={conversaId}
              agora={momento}
              aoDispensar={() => {
                dispensadas.add(a.id)
                setVersao((v) => v + 1)
              }}
            />
          ))}
        </ul>
      ) : null}
    </div>
  )
}

const ROTULO_TIPO: Record<string, string> = { imagem: 'Imagem', video: 'Vídeo', documento: 'Documento', audio: 'Áudio' }

function ItemAgendada({
  agendada: a,
  conversaId,
  agora,
  aoDispensar,
}: {
  agendada: MensagemAgendada
  conversaId: string
  agora: Date
  aoDispensar: () => void
}) {
  const eu = useEuObrigatorio()
  const membros = useMapaMembros()
  const { nome } = useAssinar()
  const editar = useEditarAgendada(conversaId)
  const cancelar = useCancelarAgendada(conversaId)
  const enviarAgora = useEnviarAgora(conversaId)
  const reenviar = useReenviarMensagemAgendada()
  const [editando, setEditando] = useState(false)
  const [confirmando, setConfirmando] = useState(false)

  const minha = a.usuario_id === eu.usuarioId
  // Tudo exige `mensagens.enviar`. O admin (acesso total) cancela e envia agora a de outros; editar é só de
  // quem agendou (a API responde 403).
  const pode = podeChave(eu, 'mensagens.enviar') && (eu.cargo.acessoTotal || minha)
  const pendente = a.status === 'pendente'
  const falhou = a.status === 'falhou'
  const autor = minha ? 'você' : (membros.get(a.usuario_id)?.nome ?? null)
  const avisar = (e: unknown) => toast.error(mensagemErroAgendar(e))

  return (
    <li className="flex items-start gap-3 px-4 py-2.5" aria-label={`Agendada para ${rotuloQuando(a.agendada_para, agora)}`}>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-texto-3">
          <span className={cn('font-medium tabular-nums', falhou ? 'text-perigo-texto' : 'text-texto')}>
            {falhou ? 'Falhou · ' : a.status === 'enviando' ? 'Enviando… · ' : ''}
            {rotuloQuando(a.agendada_para, agora)}
          </span>
          {autor ? <span>por {autor}</span> : null}
          {a.assinar ? <span>· assinada</span> : null}
        </p>
        {a.midia_nome ? (
          <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-texto-2">
            <FileText className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">
              {ROTULO_TIPO[a.tipo] ?? 'Arquivo'} · {a.midia_nome}
            </span>
          </p>
        ) : null}
        {a.texto ? <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap break-words text-[13px]">{a.texto}</p> : null}
        {falhou ? (
          <p className="mt-1 text-xs text-perigo-texto" role="status">
            {a.erro || 'Não foi possível enviar.'}
          </p>
        ) : null}
      </div>
      {pode && pendente ? (
        <div className="flex shrink-0 items-center gap-0.5">
          {minha ? (
            <Button variant="fantasma" tamanho="icone-sm" aria-label="Editar agendamento" onClick={() => setEditando(true)}>
              <Pencil />
            </Button>
          ) : null}
          <Button variant="fantasma" tamanho="icone-sm" aria-label="Cancelar agendamento" onClick={() => setConfirmando(true)}>
            <Trash2 />
          </Button>
          <Button
            variant="secundaria"
            tamanho="sm"
            carregando={enviarAgora.isPending}
            onClick={() =>
              enviarAgora.mutate(a.id, {
                // A API responde 200 também quando o envio falha: o resultado vem em `agendada.status`.
                onSuccess: (r) =>
                  r?.agendada?.status === 'falhou'
                    ? toast.error(r.agendada.erro || 'Não foi possível enviar a mensagem.')
                    : toast.success('Mensagem enviada'),
                onError: avisar,
              })
            }
          >
            <SendHorizontal /> Enviar agora
          </Button>
        </div>
      ) : null}
      {falhou ? (
        <div className="flex shrink-0 items-center gap-1">
          {pode && a.mensagem_id ? (
            <Button
              variant="secundaria"
              tamanho="sm"
              carregando={reenviar.isPending}
              onClick={() =>
                reenviar.mutate(a.mensagem_id!, {
                  onSuccess: () => {
                    toast.success('Reenviando a mensagem')
                    aoDispensar()
                  },
                  onError: avisar,
                })
              }
            >
              Tentar de novo
            </Button>
          ) : null}
          <Button variant="fantasma" tamanho="sm" onClick={aoDispensar}>
            Dispensar
          </Button>
        </div>
      ) : null}

      <DialogoAgendar
        aberto={editando}
        aoMudar={setEditando}
        modo="editar"
        inicial={{ texto: a.texto ?? '', assinar: a.assinar, quando: new Date(a.agendada_para) }}
        anexo={a.midia_nome ? { nome: a.midia_nome, tipo: a.tipo } : null}
        nomeAssinatura={nome}
        aoConfirmar={(v) =>
          editar.mutateAsync({
            id: a.id,
            texto: a.tipo === 'audio' ? undefined : v.texto || null,
            quando: v.quando,
            assinar: a.tipo === 'audio' ? undefined : v.assinar,
          })
        }
      />
      <ConfirmarDialog
        aberto={confirmando}
        aoMudar={setConfirmando}
        titulo="Cancelar agendamento?"
        descricao={`A mensagem de ${rotuloQuando(a.agendada_para, agora)} não será enviada.`}
        rotuloConfirmar="Cancelar agendamento"
        destrutivo
        carregando={cancelar.isPending}
        aoConfirmar={() =>
          cancelar.mutate(a.id, {
            onSuccess: () => {
              setConfirmando(false)
              toast.success('Agendamento cancelado')
            },
            onError: (e) => {
              setConfirmando(false)
              avisar(e)
            },
          })
        }
      />
    </li>
  )
}
