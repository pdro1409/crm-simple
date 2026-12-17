import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Check, ChevronDown, ChevronLeft, CircleAlert, CirclePause, CloudOff, Loader2, Pause, Play, Settings2, TriangleAlert, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dica } from '@/components/ui/tooltip'
import { horaCurta } from '@/lib/formato'
import { cn } from '@/lib/utils'
import { BadgeNaoPublicadas, BadgeRevisao, BadgeStatus } from '../partes'
import type { EstadoSalvamento } from '../salvador'
import type { AutomacaoEditor, GrupoAutomacao } from '../tipos'

const SEM_GRUPO = '__sem__'

export type Problema = { noId?: string; titulo?: string; mensagem: string }

export function BarraTopo({
  automacao,
  nome,
  aoNome,
  grupos,
  aoGrupo,
  estado,
  aoTentarSalvar,
  naoPublicadas,
  publicada,
  online,
  publicando,
  aoPublicar,
  aoOpcoes,
  pausando,
  aoPausarAtivar,
}: {
  automacao: AutomacaoEditor
  nome: string
  aoNome: (n: string) => void
  grupos: GrupoAutomacao[]
  aoGrupo: (id: string | null) => void
  estado: EstadoSalvamento
  aoTentarSalvar: () => void
  naoPublicadas: boolean
  publicada: boolean
  online: boolean
  publicando: boolean
  aoPublicar: () => void
  aoOpcoes: () => void
  pausando: boolean
  aoPausarAtivar: (acao: 'pausar' | 'ativar') => void
}) {
  const destaque = naoPublicadas || !publicada
  return (
    <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-borda bg-superficie px-3 py-2 lg:px-4">
      <Dica texto="Voltar para Automações" lado="bottom">
        <Button asChild variant="fantasma" tamanho="icone-sm" aria-label="Voltar para Automações">
          <Link to="/automacoes">
            <ChevronLeft />
          </Link>
        </Button>
      </Dica>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <NomeEditavel valor={nome} aoMudar={aoNome} />
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pl-1.5">
          <Select value={automacao.grupo_id ?? SEM_GRUPO} onValueChange={(v) => aoGrupo(v === SEM_GRUPO ? null : v)}>
            <SelectTrigger
              aria-label="Grupo"
              className="h-6 w-auto max-w-48 gap-1 border-transparent bg-transparent px-1.5 text-xs text-texto-2 shadow-none hover:border-borda pointer-coarse:h-9"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SEM_GRUPO}>Sem grupo</SelectItem>
              {grupos.length ? <SelectSeparator /> : null}
              {grupos.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span aria-hidden className="text-texto-3">
            ·
          </span>
          <BadgeStatus status={automacao.status} />
          {automacao.precisa_revisao ? <BadgeRevisao /> : null}
          {naoPublicadas ? <BadgeNaoPublicadas /> : null}
          <IndicadorSalvamento estado={estado} aoTentar={aoTentarSalvar} />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button variant="secundaria" tamanho="sm" onClick={aoOpcoes}>
          <Settings2 /> Opções
        </Button>
        {automacao.status === 'ativa' ? (
          <Button variant="secundaria" tamanho="sm" onClick={() => aoPausarAtivar('pausar')} carregando={pausando}>
            <Pause /> Pausar
          </Button>
        ) : automacao.status === 'pausada' ? (
          <Button variant="secundaria" tamanho="sm" onClick={() => aoPausarAtivar('ativar')} carregando={pausando}>
            <Play /> Ativar
          </Button>
        ) : null}
        <Button
          variant={destaque ? 'primaria' : 'secundaria'}
          tamanho="sm"
          onClick={aoPublicar}
          carregando={publicando}
          disabled={!online || estado.tipo === 'conflito'}
          title={!online ? 'Sem conexão' : undefined}
        >
          Publicar
        </Button>
      </div>
    </header>
  )
}

/** Nome editável no lugar: Enter ou sair do campo confirma; Esc desfaz; vazio volta ao anterior. */
function NomeEditavel({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) {
  const [texto, setTexto] = useState(valor)
  const [ultimo, setUltimo] = useState(valor)
  const [erro, setErro] = useState(false)
  if (valor !== ultimo) {
    setUltimo(valor)
    setTexto(valor)
  }
  function confirmar() {
    const limpo = texto.trim()
    if (!limpo) {
      setErro(true)
      setTexto(valor)
      return
    }
    setErro(false)
    if (limpo !== valor) aoMudar(limpo)
    else setTexto(valor)
  }
  return (
    <div className="flex min-w-0 items-center gap-2">
      <input
        aria-label="Nome da automação"
        aria-invalid={erro || undefined}
        aria-describedby={erro ? 'nome-automacao-erro' : undefined}
        value={texto}
        maxLength={120}
        size={Math.max(8, Math.min(texto.length + 1, 60))}
        onChange={(e) => {
          setTexto(e.target.value)
          setErro(false)
        }}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            setTexto(valor)
            e.currentTarget.blur()
          }
        }}
        className="h-8 min-w-0 max-w-full truncate rounded-ui border border-transparent bg-transparent px-1.5 text-base font-semibold tracking-tight text-texto hover:border-borda focus-visible:border-primaria-traco focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primaria/15"
      />
      {erro ? (
        <span id="nome-automacao-erro" role="alert" className="shrink-0 text-xs text-perigo-texto">
          Dê um nome
        </span>
      ) : null}
    </div>
  )
}

function IndicadorSalvamento({ estado, aoTentar }: { estado: EstadoSalvamento; aoTentar: () => void }) {
  let conteudo: ReactNode
  switch (estado.tipo) {
    case 'pendente':
    case 'salvando':
      conteudo = (
        <span className="inline-flex items-center gap-1 text-texto-3">
          <Loader2 className="size-3 animate-spin" aria-hidden /> Salvando…
        </span>
      )
      break
    case 'salvo':
      conteudo = (
        <span className="inline-flex items-center gap-1 text-texto-3">
          <Check className="size-3" aria-hidden /> Salvo às {horaCurta(estado.em)}
        </span>
      )
      break
    case 'ocioso':
      conteudo = (
        <span className="inline-flex items-center gap-1 text-texto-3">
          <Check className="size-3" aria-hidden /> Salvo
        </span>
      )
      break
    case 'erro':
      conteudo = (
        <span className="inline-flex items-center gap-1 text-perigo-texto" title={estado.mensagem}>
          <CircleAlert className="size-3" aria-hidden /> Não foi possível salvar ·{' '}
          <button
            type="button"
            onClick={aoTentar}
            className="rounded-[4px] font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-foco"
          >
            Tentar de novo
          </button>
        </span>
      )
      break
    case 'offline':
      conteudo = (
        <span className="inline-flex items-center gap-1 text-aviso-texto">
          <CloudOff className="size-3" aria-hidden /> Sem conexão: as alterações serão salvas quando voltar
        </span>
      )
      break
    case 'conflito':
      conteudo = (
        <span className="inline-flex items-center gap-1 text-perigo-texto">
          <CircleAlert className="size-3" aria-hidden /> Não salvo
        </span>
      )
      break
    default:
      conteudo = null
  }
  return (
    <span role="status" aria-live="polite" className="min-w-0 text-xs">
      {conteudo}
    </span>
  )
}

export function FaixaConflito({
  nome,
  recarregando,
  aoRecarregar,
  aoManter,
}: {
  nome: string | null
  recarregando: boolean
  aoRecarregar: () => void
  aoManter: () => void
}) {
  return (
    <div role="alert" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-aviso-borda bg-aviso-suave px-4 py-2 text-[13px] text-aviso-texto">
      <TriangleAlert className="size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">
        <strong className="font-semibold">{nome ?? 'Outra pessoa'}</strong> alterou este fluxo agora. Suas últimas alterações não foram
        salvas.
      </span>
      <div className="flex gap-2">
        <Button variant="secundaria" tamanho="sm" onClick={aoRecarregar} carregando={recarregando}>
          Recarregar
        </Button>
        <Button variant="secundaria" tamanho="sm" onClick={aoManter} disabled={recarregando}>
          Manter o meu
        </Button>
      </div>
    </div>
  )
}

export function FaixaPausada({ ativando, aoAtivar }: { ativando: boolean; aoAtivar: () => void }) {
  return (
    <div role="status" className="flex shrink-0 items-center gap-3 border-b border-borda bg-superficie-2 px-4 py-2 text-[13px] text-texto-2">
      <CirclePause className="size-4 shrink-0 text-texto-3" aria-hidden />
      <span className="min-w-0 flex-1">
        <strong className="font-semibold text-texto">Pausada.</strong> Nenhum lead novo entra; os que estão no fluxo ficam parados.
      </span>
      <Button variant="secundaria" tamanho="sm" onClick={aoAtivar} carregando={ativando}>
        <Play /> Ativar
      </Button>
    </div>
  )
}

export function ListaProblemas({
  problemas,
  aoIr,
  aoFechar,
}: {
  problemas: Problema[]
  aoIr: (noId: string) => void
  aoFechar: () => void
}) {
  const [aberta, setAberta] = useState(true)
  const n = problemas.length
  return (
    <section aria-label="Problemas para publicar" className="shrink-0 border-b border-perigo-borda bg-perigo-suave px-4 py-2 text-[13px] text-perigo-texto">
      <div className="flex items-center gap-2">
        <CircleAlert className="size-4 shrink-0 text-perigo-traco" aria-hidden />
        <button
          type="button"
          onClick={() => setAberta((v) => !v)}
          aria-expanded={aberta}
          className="inline-flex items-center gap-1 rounded-[4px] font-semibold focus-visible:outline-2 focus-visible:outline-foco"
        >
          {n} {n === 1 ? 'problema impede' : 'problemas impedem'} a publicação
          <ChevronDown className={cn('size-4 transition-transform', !aberta && '-rotate-90')} aria-hidden />
        </button>
        <Button variant="fantasma" tamanho="icone-sm" className="ml-auto text-perigo-texto hover:bg-perigo/10" aria-label="Fechar lista de problemas" onClick={aoFechar}>
          <X />
        </Button>
      </div>
      {aberta ? (
        <ul className="mt-1 flex max-h-40 flex-col overflow-y-auto pb-1 pl-6">
          {problemas.map((p, i) => (
            <li key={i}>
              {p.noId ? (
                <button
                  type="button"
                  onClick={() => aoIr(p.noId!)}
                  className="min-h-7 rounded-[4px] text-left hover:underline focus-visible:outline-2 focus-visible:outline-foco"
                >
                  <span className="font-medium">{p.titulo}:</span> {p.mensagem}
                </button>
              ) : (
                <span className="block min-h-7 py-1">{p.mensagem}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
