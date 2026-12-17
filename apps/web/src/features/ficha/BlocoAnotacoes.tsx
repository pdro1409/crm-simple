import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Textarea } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { mensagemDeErro } from '@/lib/api'
import { dataHora } from '@/lib/formato'
import type { LeadAnotacao } from '@/lib/tipos'
import { pode, useEuObrigatorio, usePode } from '../auth/sessao'
import { useMapaMembros } from '../config/hooks'
import { BlocoRecolhivel } from '../mensagens/BlocoRecolhivel'
import { useAnotacoesLead, useApagarAnotacao, useSalvarAnotacao } from './hooks'

const LIMITE = 5000

/**
 * "Notas" da ficha: anotações internas do lead, a mais recente no topo. O campo de nota nova fica numa caixa
 * azul clara com borda à esquerda (referência DataCrazy). Escrever, editar e apagar exigem `leads.editar`;
 * o autor edita e apaga a sua; o cargo com acesso total apaga qualquer uma.
 */
export function BlocoAnotacoes({ leadId }: { leadId: string }) {
  const podeEditar = usePode('leads.editar')
  const anotacoes = useAnotacoesLead(leadId)
  const lista = anotacoes.data ?? []
  return (
    <BlocoRecolhivel titulo="Notas" extra={lista.length > 0 ? lista.length : undefined}>
      <div className="flex flex-col gap-3">
        {podeEditar ? <NovaAnotacao leadId={leadId} /> : null}
        {anotacoes.isPending ? (
          <Skeleton className="h-12" />
        ) : anotacoes.isError ? (
          <p className="text-[13px] text-texto-3">Não foi possível carregar as notas.</p>
        ) : lista.length === 0 ? (
          podeEditar ? null : <p className="text-[13px] text-texto-3">Sem notas.</p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {lista.map((a) => (
              <ItemAnotacao key={a.id} anotacao={a} />
            ))}
          </ul>
        )}
      </div>
    </BlocoRecolhivel>
  )
}

function Contador({ texto }: { texto: string }) {
  if (texto.length < LIMITE - 500) return null
  return (
    <span className={`text-xs tabular-nums ${texto.length > LIMITE ? 'text-perigo-texto' : 'text-texto-3'}`}>
      {texto.length}/{LIMITE}
    </span>
  )
}

function NovaAnotacao({ leadId }: { leadId: string }) {
  const id = useId()
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const salvar = useSalvarAnotacao()

  function enviar(e?: FormEvent) {
    e?.preventDefault()
    if (!texto.trim() || texto.length > LIMITE) return
    setErro(null)
    salvar.mutate(
      { leadId, texto },
      { onSuccess: () => setTexto(''), onError: (e) => setErro(mensagemDeErro(e)) },
    )
  }

  function aoTeclar(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      enviar()
    }
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-2">
      <Textarea
        id={id}
        aria-label="Nova nota"
        placeholder="Escreva uma nota…"
        rows={2}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={aoTeclar}
        aria-invalid={erro ? true : undefined}
        className="resize-y rounded-ui border-0 border-l-[3px] border-l-primaria-traco bg-primaria-suave text-[13px] shadow-none hover:border-l-primaria-traco focus-visible:border-l-primaria-traco placeholder:text-texto-2 focus-visible:ring-3 focus-visible:ring-primaria/15 pointer-coarse:text-base"
      />
      {erro ? (
        <p role="alert" className="text-xs text-perigo-texto">
          {erro}
        </p>
      ) : null}
      {texto.trim() ? (
        <div className="flex items-center justify-end gap-2">
          <Contador texto={texto} />
          <Button type="button" variant="fantasma" tamanho="sm" onClick={() => setTexto('')}>
            Cancelar
          </Button>
          <Button type="submit" tamanho="sm" disabled={texto.length > LIMITE} carregando={salvar.isPending} textoCarregando="Salvando…">
            Salvar nota
          </Button>
        </div>
      ) : null}
    </form>
  )
}

function ItemAnotacao({ anotacao: a }: { anotacao: LeadAnotacao }) {
  const eu = useEuObrigatorio()
  const membros = useMapaMembros()
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState(a.texto)
  const [erro, setErro] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState(false)
  const salvar = useSalvarAnotacao()
  const apagar = useApagarAnotacao()

  const podeEditar = pode(eu, 'leads.editar')
  const minha = a.autor_id === eu.usuarioId
  const podeEditarEsta = podeEditar && minha
  const podeApagar = podeEditar && (minha || eu.cargo.acessoTotal)
  const autor = minha ? 'Você' : a.autor_id ? (membros.get(a.autor_id)?.nome ?? 'Ex-atendente') : 'Ex-atendente'

  function salvarEdicao(e?: FormEvent) {
    e?.preventDefault()
    if (!texto.trim() || texto.length > LIMITE) return
    if (texto === a.texto) {
      setEditando(false)
      return
    }
    setErro(null)
    salvar.mutate(
      { leadId: a.lead_id, id: a.id, texto },
      { onSuccess: () => setEditando(false), onError: (e) => setErro(mensagemDeErro(e)) },
    )
  }

  return (
    <li className="rounded-ui border border-borda bg-superficie-2 px-3 py-2">
      <div className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-texto-3">
        <span className="font-medium text-texto-2">{autor}</span>
        <span className="tabular-nums">{dataHora(a.criado_em)}</span>
        {a.editado_em ? <span>· editada</span> : null}
      </div>
      {editando ? (
        <form onSubmit={salvarEdicao} className="mt-1.5 flex flex-col gap-2">
          <Textarea
            autoFocus
            aria-label="Editar nota"
            rows={3}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setTexto(a.texto)
                setErro(null)
                setEditando(false)
              } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                salvarEdicao()
              }
            }}
            className="resize-y bg-superficie text-[13px] pointer-coarse:text-base"
          />
          {erro ? (
            <p role="alert" className="text-xs text-perigo-texto">
              {erro}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-2">
            <Contador texto={texto} />
            <Button
              type="button"
              variant="fantasma"
              tamanho="sm"
              onClick={() => {
                setTexto(a.texto)
                setErro(null)
                setEditando(false)
              }}
            >
              Cancelar
            </Button>
            <Button type="submit" tamanho="sm" disabled={!texto.trim() || texto.length > LIMITE} carregando={salvar.isPending}>
              Salvar
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-1 whitespace-pre-wrap break-words text-[13px] leading-5 text-texto">{a.texto}</p>
      )}
      {!editando && (podeEditarEsta || podeApagar) ? (
        <div className="-mb-1 mt-1 flex gap-1">
          {podeEditarEsta ? (
            <Button
              variant="link"
              tamanho="sm"
              className="text-xs pointer-coarse:min-h-11"
              onClick={() => {
                setTexto(a.texto)
                setEditando(true)
              }}
            >
              Editar
            </Button>
          ) : null}
          {podeApagar ? (
            <Button
              variant="link"
              tamanho="sm"
              className="ml-2 text-xs text-perigo-texto pointer-coarse:min-h-11"
              onClick={() => setConfirmar(true)}
            >
              Apagar
            </Button>
          ) : null}
        </div>
      ) : null}
      {erro && !editando ? (
        <p role="alert" className="mt-1 text-xs text-perigo-texto">
          {erro}
        </p>
      ) : null}
      <ConfirmarDialog
        aberto={confirmar}
        aoMudar={setConfirmar}
        titulo="Apagar nota?"
        descricao={minha ? 'A nota some para todos.' : `A nota de ${autor} some para todos.`}
        rotuloConfirmar="Apagar"
        destrutivo
        carregando={apagar.isPending}
        aoConfirmar={() =>
          apagar.mutate(
            { leadId: a.lead_id, id: a.id },
            {
              onSuccess: () => setConfirmar(false),
              onError: (e) => {
                setConfirmar(false)
                setErro(mensagemDeErro(e))
              },
            },
          )
        }
      />
    </li>
  )
}
