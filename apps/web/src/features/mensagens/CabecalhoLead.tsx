import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Copy, Pencil, SquareArrowUpRightExit } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { dataCompleta, formatarTelefone } from '@/lib/formato'
import { useFotoLead } from '@/lib/fotos-leads'
import { usePode } from '../auth/sessao'
import { SeloAniversario } from '../ficha/SeloAniversario'
import type { LeadDetalhe } from './hooks-lead'
import { useRenomearLead } from './hooks-lead'

/** Copia o telefone (como aparece na tela) e avisa com toast. */
async function copiarTelefone(telefone: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(formatarTelefone(telefone))
    toast.success('Telefone copiado')
  } catch {
    toast.error('Não foi possível copiar o telefone.')
  }
}

/**
 * Topo da ficha do lead: foto de 40 px, nome (editável) com o atalho que abre o lead na tela de Leads (só em
 * Mensagens), as tags (`tags`) e, discretos, o telefone com copiar e "Lead desde".
 */
export function CabecalhoLead({
  lead,
  tags,
  linkLeads = false,
}: {
  lead: Pick<LeadDetalhe, 'id' | 'nome' | 'telefone' | 'foto_path' | 'criado_em'> &
    Partial<Pick<LeadDetalhe, 'aniversario_dia' | 'aniversario_mes'>>
  /** Chips das tags + "Adicionar tags", abaixo do nome. */
  tags?: ReactNode
  /** Mostra o ícone que abre o lead em `/leads?lead=<id>` (na ficha de Mensagens). */
  linkLeads?: boolean
}) {
  const podeEditar = usePode('leads.editar')
  const foto = useFotoLead(lead.foto_path)
  const [editando, setEditando] = useState(false)
  const [valor, setValor] = useState(lead.nome ?? '')
  const renomear = useRenomearLead()
  const telefone = formatarTelefone(lead.telefone)

  function salvar() {
    const limpo = valor.trim()
    setEditando(false)
    if (limpo && limpo !== (lead.nome ?? '')) renomear.mutate({ leadId: lead.id, nome: limpo })
  }

  function aoTeclar(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') salvar()
    if (e.key === 'Escape') {
      setValor(lead.nome ?? '')
      setEditando(false)
    }
  }

  const nome = (renomear.isPending ? valor : lead.nome)?.trim() || ''
  const desde = dataCompleta(lead.criado_em)

  const abrirEmLeads = linkLeads ? (
    <Link
      to={`/leads?lead=${lead.id}`}
      aria-label="Abrir lead na tela de Leads"
      title="Abrir lead na tela de Leads"
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-ui text-texto-3 hover:bg-hover hover:text-texto focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:size-11"
    >
      <SquareArrowUpRightExit className="size-4" aria-hidden />
    </Link>
  ) : null

  return (
    <header className="flex items-start gap-3 border-b border-borda bg-superficie px-5 py-4">
      <Avatar nome={nome || telefone} semente={lead.id} src={foto} className="mt-0.5 size-10 text-sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-0.5">
          {!podeEditar ? (
            <p className="flex h-8 min-w-0 items-center gap-1.5" title={nome || telefone}>
              <span className="truncate text-[17px] font-semibold tracking-tight">{nome || telefone}</span>
              <SeloAniversario dia={lead.aniversario_dia} mes={lead.aniversario_mes} className="text-base" />
            </p>
          ) : editando ? (
            <input
              autoFocus
              value={valor}
              maxLength={120}
              aria-label="Nome do lead"
              onChange={(e) => setValor(e.target.value)}
              onBlur={salvar}
              onKeyDown={aoTeclar}
              className="h-8 w-full min-w-0 rounded-ui border border-primaria-traco bg-superficie px-2 text-[17px] font-semibold outline-none ring-3 ring-primaria/15 pointer-coarse:h-11 pointer-coarse:text-base"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setValor(lead.nome ?? '')
                setEditando(true)
              }}
              title={nome || telefone}
              className="group -mx-1 flex h-8 min-w-0 items-center gap-1.5 rounded-ui px-1 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:h-11"
              aria-label={`Editar nome de ${nome || telefone}`}
            >
              <span className="truncate text-[17px] font-semibold tracking-tight">{nome || telefone}</span>
              <SeloAniversario dia={lead.aniversario_dia} mes={lead.aniversario_mes} className="text-base" />
              <Pencil
                aria-hidden
                className="size-3.5 shrink-0 text-texto-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-60"
              />
            </button>
          )}
          {editando ? null : abrirEmLeads}
        </div>
        {tags}
        <div className="flex min-w-0 flex-wrap items-center gap-x-1 text-xs text-texto-3">
          <span className="flex min-w-0 items-center">
            <span className="truncate tabular-nums text-texto-2">{telefone}</span>
            <Button
              variant="fantasma"
              tamanho="icone-sm"
              aria-label="Copiar telefone"
              onClick={() => void copiarTelefone(lead.telefone)}
              className="text-texto-3 [&_svg]:size-3.5"
            >
              <Copy />
            </Button>
          </span>
          {desde ? <span className="tabular-nums">Lead desde {desde}</span> : null}
        </div>
      </div>
    </header>
  )
}
