import { useState, type KeyboardEvent } from 'react'
import { Copy, Pencil } from 'lucide-react'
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

/** Topo do painel do lead: foto, nome (editável), telefone com copiar e "Lead desde". */
export function CabecalhoLead({
  lead,
}: {
  lead: Pick<LeadDetalhe, 'id' | 'nome' | 'telefone' | 'foto_path' | 'criado_em'> &
    Partial<Pick<LeadDetalhe, 'aniversario_dia' | 'aniversario_mes'>>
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

  return (
    <header className="flex items-center gap-3.5 border-b border-borda bg-linear-to-b from-primaria/5 to-transparent px-5 py-4">
      <Avatar nome={nome || telefone} semente={lead.id} src={foto} className="size-[54px] text-base" />
      <div className="min-w-0 flex-1">
        {!podeEditar ? (
          <p className="flex h-8 min-w-0 items-center gap-1.5" title={nome || telefone}>
            <span className="truncate text-xl font-semibold tracking-tight">{nome || telefone}</span>
            <SeloAniversario dia={lead.aniversario_dia} mes={lead.aniversario_mes} className="text-lg" />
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
            className="h-8 w-full rounded-ui border border-primaria bg-superficie px-2 text-xl font-semibold outline-none ring-3 ring-primaria/15"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setValor(lead.nome ?? '')
              setEditando(true)
            }}
            title={nome || telefone}
            className="group -mx-1 flex h-8 max-w-[calc(100%+0.5rem)] items-center gap-1.5 rounded-ui px-1 text-left hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco"
            aria-label={`Editar nome de ${nome || telefone}`}
          >
            <span className="truncate text-xl font-semibold tracking-tight">{nome || telefone}</span>
            <SeloAniversario dia={lead.aniversario_dia} mes={lead.aniversario_mes} className="text-lg" />
            <Pencil
              aria-hidden
              className="size-3.5 shrink-0 text-texto-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-60"
            />
          </button>
        )}
        <div className="mt-0.5 flex items-center gap-1">
          <span className="truncate text-sm tabular-nums text-texto-2">{telefone}</span>
          <Button
            variant="fantasma"
            tamanho="icone-sm"
            aria-label="Copiar telefone"
            onClick={() => void copiarTelefone(lead.telefone)}
            className="text-texto-3 [&_svg]:size-3.5"
          >
            <Copy />
          </Button>
        </div>
        {desde ? <p className="text-xs tabular-nums text-texto-3">Lead desde {desde}</p> : null}
      </div>
    </header>
  )
}
