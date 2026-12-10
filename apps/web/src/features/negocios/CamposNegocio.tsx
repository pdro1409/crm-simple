import { useId, useState, type KeyboardEvent } from 'react'
import { TriangleAlert } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { estiloCampo } from '@/components/ui/input'
import { avisarErro } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useCamposFunil, type FunilCampo } from '../funil/hooks-campos'
import { foraDaLista, lerNumero, numeroParaEdicao, textoDoValor, type ValorJson } from './formato-card'
import { useSalvarCampo, useValoresCampos } from './hooks-card'

/** Campos adicionais do funil em que o negócio está, editáveis por tipo. Card (popover) e painel. */
export function CamposNegocio({ negocioId, funilId, podeEditar }: { negocioId: string; funilId: string; podeEditar: boolean }) {
  const campos = useCamposFunil(funilId)
  const valores = useValoresCampos(negocioId)
  const salvar = useSalvarCampo()

  if (campos.isPending || valores.isPending) {
    return (
      <div aria-busy="true" aria-label="Carregando campos" className="flex flex-col gap-2">
        <Skeleton className="h-9" />
        <Skeleton className="h-9" />
      </div>
    )
  }
  if (campos.isError || valores.isError) {
    return (
      <p className="text-[13px] text-texto-3">
        Não foi possível carregar os campos.{' '}
        <button
          type="button"
          onClick={() => {
            void campos.refetch()
            void valores.refetch()
          }}
          className="text-primaria-texto underline underline-offset-2"
        >
          Tentar de novo
        </button>
      </p>
    )
  }
  const lista = campos.data ?? []
  if (lista.length === 0) {
    return <p className="text-[13px] text-texto-3">Este funil não tem campos adicionais. Crie em Editar funil.</p>
  }
  const porCampo = new Map((valores.data ?? []).map((v) => [v.campo_id, v.valor as ValorJson]))

  return (
    <div className="flex flex-col gap-3">
      {lista.map((c) => (
        <EditorCampo
          key={c.id}
          campo={c}
          valor={porCampo.get(c.id) ?? null}
          podeEditar={podeEditar}
          aoSalvar={(valor) => salvar.mutate({ negocioId, campoId: c.id, valor }, { onError: avisarErro })}
        />
      ))}
    </div>
  )
}

type PropsEditor = {
  campo: Pick<FunilCampo, 'id' | 'nome' | 'tipo' | 'opcoes'>
  valor: ValorJson | null
  podeEditar: boolean
  aoSalvar: (valor: ValorJson | null) => void
}

/** Rótulo + editor do tipo (texto, número, data, lista, sim/não). Sem permissão, só o valor. */
export function EditorCampo({ campo, valor, podeEditar, aoSalvar }: PropsEditor) {
  const id = useId()
  const fora = campo.tipo === 'lista' && foraDaLista(campo.opcoes, valor)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="truncate text-xs font-medium text-texto-2" title={campo.nome}>
        {campo.nome}
      </label>
      {!podeEditar ? (
        <p id={id} className={cn('break-words text-[13px]', valor === null && 'text-texto-3')}>
          {textoDoValor(campo.tipo, valor) || '—'}
        </p>
      ) : campo.tipo === 'texto' ? (
        <EditorTexto id={id} valor={typeof valor === 'string' ? valor : ''} aoSalvar={(t) => aoSalvar(t.trim() ? t.trim() : null)} />
      ) : campo.tipo === 'numero' ? (
        <EditorNumero id={id} valor={typeof valor === 'number' ? valor : null} aoSalvar={aoSalvar} />
      ) : campo.tipo === 'data' ? (
        <EditorData id={id} valor={typeof valor === 'string' ? valor : ''} aoSalvar={aoSalvar} />
      ) : campo.tipo === 'lista' ? (
        <select
          id={id}
          value={typeof valor === 'string' ? valor : ''}
          aria-invalid={fora || undefined}
          aria-describedby={fora ? `${id}-fora` : undefined}
          onChange={(e) => aoSalvar(e.target.value || null)}
          className={cn(estiloCampo, 'h-8 pointer-coarse:h-11', fora && 'border-aviso-borda aria-invalid:border-aviso-borda')}
        >
          <option value="">—</option>
          {(campo.opcoes ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
          {fora ? <option value={String(valor)}>{String(valor)} (fora da lista)</option> : null}
        </select>
      ) : campo.tipo === 'sim_nao' ? (
        <div id={id} role="group" aria-label={campo.nome} className="flex gap-1.5">
          {([true, false] as const).map((v) => (
            <button
              key={String(v)}
              type="button"
              aria-pressed={valor === v}
              onClick={() => aoSalvar(valor === v ? null : v)}
              className={cn(
                'h-8 min-w-14 rounded-ui border px-3 text-[13px] font-medium transition-colors pointer-coarse:h-11',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
                valor === v ? 'border-primaria/50 bg-primaria-suave text-primaria-texto' : 'border-borda bg-superficie text-texto-2 hover:bg-hover',
              )}
            >
              {v ? 'Sim' : 'Não'}
            </button>
          ))}
        </div>
      ) : (
        <p id={id} className="text-[13px]">{textoDoValor(campo.tipo, valor) || '—'}</p>
      )}
      {fora ? (
        <p id={`${id}-fora`} className="flex items-center gap-1 text-xs text-aviso-texto">
          <TriangleAlert aria-hidden className="size-3.5" /> Valor fora da lista
        </p>
      ) : null}
    </div>
  )
}

/** Enter ou sair do campo salva; Esc volta ao valor salvo. */
function teclas(aoCancelar: () => void) {
  return (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.currentTarget.blur()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      aoCancelar()
    }
  }
}

/** Texto local que acompanha o valor de fora quando ele muda (recarga). */
function useTextoLocal(externo: string) {
  const [texto, setTexto] = useState(externo)
  const [base, setBase] = useState(externo)
  if (externo !== base) {
    setBase(externo)
    setTexto(externo)
  }
  return [texto, setTexto] as const
}

function EditorTexto({ id, valor, aoSalvar }: { id: string; valor: string; aoSalvar: (t: string) => void }) {
  const [texto, setTexto] = useTextoLocal(valor)
  return (
    <input
      id={id}
      value={texto}
      maxLength={1000}
      placeholder="Adicionar"
      onChange={(e) => setTexto(e.target.value)}
      onBlur={() => texto.trim() !== valor && aoSalvar(texto)}
      onKeyDown={teclas(() => setTexto(valor))}
      className={cn(estiloCampo, 'h-8 pointer-coarse:h-11')}
    />
  )
}

function EditorNumero({ id, valor, aoSalvar }: { id: string; valor: number | null; aoSalvar: (n: number | null) => void }) {
  const salvo = valor === null ? '' : numeroParaEdicao(valor)
  const [texto, setTexto] = useTextoLocal(salvo)
  const [erro, setErro] = useState(false)
  const salvar = () => {
    if (texto.trim() === salvo) return setErro(false)
    const n = lerNumero(texto)
    if (n === undefined) return setErro(true)
    setErro(false)
    aoSalvar(n)
  }
  return (
    <>
      <input
        id={id}
        value={texto}
        inputMode="decimal"
        placeholder="0"
        aria-invalid={erro || undefined}
        aria-describedby={erro ? `${id}-erro` : undefined}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={salvar}
        onKeyDown={teclas(() => {
          setTexto(salvo)
          setErro(false)
        })}
        className={cn(estiloCampo, 'h-8 tabular-nums pointer-coarse:h-11')}
      />
      {erro ? (
        <p id={`${id}-erro`} role="alert" className="text-xs text-perigo-texto">
          Número inválido. Ex.: 1.234,5
        </p>
      ) : null}
    </>
  )
}

/** Ano com 4 dígitos (≥ 1000): a digitação pelo teclado passa por "0002-…", "0020-…" antes de "2026-…". */
const DATA_COMPLETA = /^[1-9]\d{3}-\d{2}-\d{2}$/

/**
 * Data com estado local: salva ao sair do campo ou no Enter, só se mudou e está completa (ou vazia, que apaga).
 * Não grava a cada tecla enquanto a pessoa digita o ano.
 */
function EditorData({ id, valor, aoSalvar }: { id: string; valor: string; aoSalvar: (v: string | null) => void }) {
  const [rascunho, setRascunho] = useState<string | null>(null)
  const atual = rascunho ?? valor
  const confirmar = () => {
    if (rascunho === null) return
    setRascunho(null)
    if (rascunho === valor) return
    if (rascunho === '') aoSalvar(null)
    else if (DATA_COMPLETA.test(rascunho)) aoSalvar(rascunho)
  }
  return (
    <input
      id={id}
      type="date"
      value={atual}
      onChange={(e) => setRascunho(e.target.value)}
      onBlur={confirmar}
      onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          confirmar()
        } else if (e.key === 'Escape' && rascunho !== null) {
          e.stopPropagation()
          setRascunho(null)
        }
      }}
      className={cn(estiloCampo, 'h-8 pointer-coarse:h-11')}
    />
  )
}
