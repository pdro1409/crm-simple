import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { Campo, Input, estiloCampo } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { mensagemDeErro } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { LeadDetalhe } from '../mensagens/hooks-lead'
import { consultarCep } from './cep'
import { formatarCep, mascararCepDigitando, UFS, type Endereco } from './formato'
import { useAtualizarLead } from './hooks'

type Valores = Record<keyof Endereco, string>
type EstadoCep = 'parado' | 'buscando' | 'achou' | 'nao_encontrado' | 'falha'

const AVISO_CEP: Partial<Record<EstadoCep, string>> = {
  nao_encontrado: 'CEP não encontrado. Preencha o endereço.',
  falha: 'Não foi possível consultar o CEP. Preencha o endereço.',
}

function valoresDe(lead: Endereco): Valores {
  return {
    cep: lead.cep ? formatarCep(lead.cep) : '',
    logradouro: lead.logradouro ?? '',
    numero: lead.numero ?? '',
    complemento: lead.complemento ?? '',
    bairro: lead.bairro ?? '',
    cidade: lead.cidade ?? '',
    uf: lead.uf ?? '',
  }
}

/**
 * Formulário do endereço. Ao completar 8 dígitos no CEP, consulta o ViaCEP e preenche rua, bairro,
 * cidade e UF (tudo continua editável). CEP inexistente ou falha de rede: avisa e deixa digitar.
 */
export function DialogoEndereco({
  lead,
  aberto,
  aoMudar,
  buscarCep = consultarCep,
}: {
  lead: LeadDetalhe
  aberto: boolean
  aoMudar: (aberto: boolean) => void
  /** Injeção para testes. */
  buscarCep?: typeof consultarCep
}) {
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      <DialogContent titulo="Endereço" largura="md">
        {aberto ? <FormEndereco lead={lead} aoFechar={() => aoMudar(false)} buscarCep={buscarCep} /> : null}
      </DialogContent>
    </Dialog>
  )
}

export function FormEndereco({
  lead,
  aoFechar,
  buscarCep = consultarCep,
}: {
  lead: LeadDetalhe
  aoFechar: () => void
  buscarCep?: typeof consultarCep
}) {
  const id = useId()
  const [v, setV] = useState<Valores>(() => valoresDe(lead))
  const [cep, setCep] = useState<EstadoCep>('parado')
  const [erro, setErro] = useState<string | null>(null)
  const ultimoCep = useRef(lead.cep ?? '')
  const controle = useRef<AbortController | null>(null)
  const numeroRef = useRef<HTMLInputElement>(null)
  const atualizar = useAtualizarLead()

  useEffect(() => () => controle.current?.abort(), [])

  const mudar = (campo: keyof Valores, valor: string) => setV((a) => ({ ...a, [campo]: valor }))

  async function aoMudarCep(texto: string) {
    const mascarado = mascararCepDigitando(texto)
    mudar('cep', mascarado)
    const d = mascarado.replace(/\D/g, '')
    if (d.length !== 8) {
      if (cep !== 'parado') setCep('parado')
      return
    }
    if (d === ultimoCep.current) return
    ultimoCep.current = d
    controle.current?.abort()
    const ac = new AbortController()
    controle.current = ac
    setCep('buscando')
    const r = await buscarCep(d, { signal: ac.signal })
    if (ac.signal.aborted) return
    if (r.tipo === 'ok') {
      setV((a) => ({
        ...a,
        logradouro: r.logradouro || a.logradouro,
        bairro: r.bairro || a.bairro,
        cidade: r.cidade || a.cidade,
        uf: r.uf || a.uf,
      }))
      setCep('achou')
      numeroRef.current?.focus()
    } else {
      setCep(r.tipo)
    }
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    const d = v.cep.replace(/\D/g, '')
    if (d && d.length !== 8) {
      setErro('CEP precisa de 8 dígitos.')
      return
    }
    setErro(null)
    const nulo = (s: string) => s.trim() || null
    atualizar.mutate(
      {
        leadId: lead.id,
        dados: {
          cep: d || null,
          logradouro: nulo(v.logradouro),
          numero: nulo(v.numero),
          complemento: nulo(v.complemento),
          bairro: nulo(v.bairro),
          cidade: nulo(v.cidade),
          uf: nulo(v.uf),
        },
      },
      { onSuccess: aoFechar, onError: (e) => setErro(mensagemDeErro(e)) },
    )
  }

  const aviso = AVISO_CEP[cep]
  return (
    <form onSubmit={enviar} aria-label="Endereço" className="grid grid-cols-6 gap-3">
      <Campo rotulo="CEP" htmlFor={`${id}-cep`} className="col-span-3">
        <div className="relative">
          <Input
            id={`${id}-cep`}
            autoFocus
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="00000-000"
            value={v.cep}
            onChange={(e) => void aoMudarCep(e.target.value)}
            aria-describedby={aviso ? `${id}-cep-dica` : undefined}
          />
          {cep === 'buscando' ? (
            <span role="status" className="absolute inset-y-0 right-2 flex items-center gap-1 text-xs text-texto-3">
              <Spinner className="size-3.5" />
              <span className="sr-only">Buscando CEP</span>
            </span>
          ) : null}
        </div>
        {aviso ? (
          <p id={`${id}-cep-dica`} role="status" className="text-xs text-aviso-texto">
            {aviso}
          </p>
        ) : null}
      </Campo>
      <Campo rotulo="Número" htmlFor={`${id}-numero`} className="col-span-3">
        <Input id={`${id}-numero`} ref={numeroRef} maxLength={20} value={v.numero} onChange={(e) => mudar('numero', e.target.value)} />
      </Campo>
      <Campo rotulo="Rua" htmlFor={`${id}-logradouro`} className="col-span-6">
        <Input
          id={`${id}-logradouro`}
          autoComplete="address-line1"
          maxLength={200}
          value={v.logradouro}
          onChange={(e) => mudar('logradouro', e.target.value)}
        />
      </Campo>
      <Campo rotulo="Complemento" htmlFor={`${id}-complemento`} className="col-span-6 sm:col-span-3">
        <Input
          id={`${id}-complemento`}
          maxLength={100}
          value={v.complemento}
          onChange={(e) => mudar('complemento', e.target.value)}
        />
      </Campo>
      <Campo rotulo="Bairro" htmlFor={`${id}-bairro`} className="col-span-6 sm:col-span-3">
        <Input id={`${id}-bairro`} maxLength={100} value={v.bairro} onChange={(e) => mudar('bairro', e.target.value)} />
      </Campo>
      <Campo rotulo="Cidade" htmlFor={`${id}-cidade`} className="col-span-4">
        <Input
          id={`${id}-cidade`}
          autoComplete="address-level2"
          maxLength={100}
          value={v.cidade}
          onChange={(e) => mudar('cidade', e.target.value)}
        />
      </Campo>
      <Campo rotulo="UF" htmlFor={`${id}-uf`} className="col-span-2">
        <select
          id={`${id}-uf`}
          value={v.uf}
          onChange={(e) => mudar('uf', e.target.value)}
          className={cn(estiloCampo, 'h-9 px-2 pointer-coarse:h-11')}
        >
          <option value="">—</option>
          {UFS.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </Campo>
      {erro ? (
        <p role="alert" className="col-span-6 text-xs text-perigo-texto">
          {erro}
        </p>
      ) : null}
      <DialogRodape className="col-span-6">
        <Button type="button" variant="secundaria" onClick={aoFechar}>
          Cancelar
        </Button>
        <Button type="submit" carregando={atualizar.isPending} textoCarregando="Salvando…">
          Salvar
        </Button>
      </DialogRodape>
    </form>
  )
}
