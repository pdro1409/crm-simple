import { useId, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input, Label } from '@/components/ui/input'
import { mensagemDeErro } from '@/lib/api'
import { formatarTelefone } from '@/lib/formato'
import type { LeadTelefone } from '@/lib/tipos'
import { useRemoverTelefone, useSalvarTelefone } from './hooks'

const ROTULOS = ['Trabalho', 'Recado', 'Casa', 'Pessoal']

/** Formulário curto (no popover) de telefone extra: número e rótulo livre, com sugestões. */
export function FormTelefone({
  leadId,
  telefone,
  aoFechar,
}: {
  leadId: string
  telefone?: LeadTelefone
  aoFechar: () => void
}) {
  const id = useId()
  const [numero, setNumero] = useState(telefone ? formatarTelefone(telefone.numero) : '')
  const [rotulo, setRotulo] = useState(telefone?.rotulo ?? '')
  const [erro, setErro] = useState<string | null>(null)
  const salvar = useSalvarTelefone()
  const remover = useRemoverTelefone()

  function enviar(e: FormEvent) {
    e.preventDefault()
    const digitos = numero.replace(/\D/g, '')
    if (digitos.length < 8 || digitos.length > 15) {
      setErro('Telefone inválido.')
      return
    }
    setErro(null)
    salvar.mutate(
      { leadId, id: telefone?.id, numero, rotulo: rotulo.trim() || null },
      { onSuccess: aoFechar, onError: (e) => setErro(mensagemDeErro(e)) },
    )
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-3" aria-label={telefone ? 'Editar telefone' : 'Adicionar telefone'}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-numero`}>Telefone</Label>
        <Input
          id={`${id}-numero`}
          autoFocus
          type="tel"
          inputMode="tel"
          autoComplete="off"
          placeholder="(11) 98765-4321"
          maxLength={20}
          value={numero}
          onChange={(e) => setNumero(e.target.value)}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-rotulo`}>Rótulo</Label>
        <Input
          id={`${id}-rotulo`}
          list={`${id}-sugestoes`}
          placeholder="Trabalho, Recado…"
          maxLength={30}
          value={rotulo}
          onChange={(e) => setRotulo(e.target.value)}
        />
        <datalist id={`${id}-sugestoes`}>
          {ROTULOS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </div>
      {erro ? (
        <p id={`${id}-erro`} role="alert" className="text-xs text-perigo-texto">
          {erro}
        </p>
      ) : null}
      <div className="flex items-center gap-2">
        {telefone ? (
          <Button
            type="button"
            variant="perigo-fantasma"
            tamanho="sm"
            carregando={remover.isPending}
            onClick={() =>
              remover.mutate(
                { leadId, id: telefone.id },
                { onSuccess: aoFechar, onError: (e) => setErro(mensagemDeErro(e)) },
              )
            }
          >
            Remover
          </Button>
        ) : null}
        <Button type="button" variant="secundaria" tamanho="sm" className="ml-auto" onClick={aoFechar}>
          Cancelar
        </Button>
        <Button type="submit" tamanho="sm" carregando={salvar.isPending} textoCarregando="Salvando…">
          Salvar
        </Button>
      </div>
    </form>
  )
}
