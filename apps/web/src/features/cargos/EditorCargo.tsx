import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { Campo, Input } from '@/components/ui/input'
import { OpcaoRadio, RadioGroup } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import {
  ALCANCES_FUNIS,
  ALCANCES_LEADS,
  ROTULOS_ALCANCE_FUNIS,
  ROTULOS_ALCANCE_LEADS,
  TITULO_ALCANCE_LEADS,
  DICA_ALCANCE_LEADS,
  type AlcanceFunis,
  type AlcanceLeads,
} from '@/lib/alcance'
import { ApiError, mensagemDeErro } from '@/lib/api'
import { alternarChave, GRUPOS, ROTULOS, type Chave, type GrupoPermissoes } from '@/lib/permissoes'

/** Dicas curtas abaixo de uma permissão no editor. */
const DICAS: Partial<Record<Chave, string>> = {
  'conexoes.gerenciar': 'Quem gerencia conexões escolhe quem atende cada número, inclusive a si mesmo.',
}
import { useSalvarCargo, type Cargo } from './hooks'

export const NOME_CARGO_MAX = 60

/** Criar (`cargo` null) ou editar um cargo: nome e permissões por grupo. */
export function EditorCargoDialog({
  aberto,
  cargo,
  aoFechar,
}: {
  aberto: boolean
  cargo: Cargo | null
  aoFechar: () => void
}) {
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      {aberto ? <ConteudoEditor key={cargo?.id ?? 'novo'} cargo={cargo} aoFechar={aoFechar} /> : null}
    </Dialog>
  )
}

function ConteudoEditor({ cargo, aoFechar }: { cargo: Cargo | null; aoFechar: () => void }) {
  const salvar = useSalvarCargo()
  const [nome, setNome] = useState(cargo?.nome ?? '')
  const [chaves, setChaves] = useState<Chave[]>(cargo?.chaves ?? [])
  const [alcanceFunis, setAlcanceFunis] = useState<AlcanceFunis>(cargo?.alcanceFunis ?? 'todos')
  const [alcanceLeads, setAlcanceLeads] = useState<AlcanceLeads>(cargo?.alcanceLeads ?? 'todos')
  const [erroNome, setErroNome] = useState<string | null>(null)
  const limpo = nome.trim()

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!limpo) return
    setErroNome(null)
    salvar.mutate(
      { id: cargo?.id ?? null, nome: limpo, chaves, alcanceFunis, alcanceLeads },
      {
        onSuccess: (salvo) => {
          toast.success(cargo ? 'Cargo salvo' : 'Cargo criado', { description: salvo?.nome ?? limpo })
          aoFechar()
        },
        onError: (erro) => {
          if (erro instanceof ApiError && erro.codigo === 'duplicado') setErroNome('Já existe um cargo com esse nome.')
          else toast.error(mensagemDeErro(erro))
        },
      },
    )
  }

  const mudar = (chave: Chave, ligada: boolean) => setChaves((atuais) => alternarChave(atuais, chave, ligada))

  return (
    <DialogContent titulo={cargo ? 'Editar cargo' : 'Novo cargo'} largura="lg">
      <form className="flex flex-col gap-4" onSubmit={enviar} aria-label={cargo ? `Editar ${cargo.nome}` : 'Novo cargo'}>
        <Campo rotulo="Nome" htmlFor="cargo-nome" erro={erroNome}>
          <Input
            id="cargo-nome"
            required
            autoFocus
            autoComplete="off"
            maxLength={NOME_CARGO_MAX}
            value={nome}
            aria-invalid={erroNome ? true : undefined}
            aria-describedby={erroNome ? 'cargo-nome-erro' : undefined}
            onChange={(e) => {
              setNome(e.target.value)
              setErroNome(null)
            }}
          />
        </Campo>
        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium">Permissões</p>
          {GRUPOS.map((g) => (
            <GrupoEditor key={g.nome} grupo={g} chaves={chaves} aoMudar={mudar} />
          ))}
        </div>
        <EscolhaAlcance
          titulo="Funis que vê"
          id="alcance-funis"
          valor={alcanceFunis}
          opcoes={ALCANCES_FUNIS}
          rotulos={ROTULOS_ALCANCE_FUNIS}
          aoMudar={setAlcanceFunis}
        />
        <EscolhaAlcance
          titulo={TITULO_ALCANCE_LEADS}
          id="alcance-leads"
          valor={alcanceLeads}
          opcoes={ALCANCES_LEADS}
          rotulos={ROTULOS_ALCANCE_LEADS}
          aoMudar={setAlcanceLeads}
          dica={DICA_ALCANCE_LEADS}
        />
        <DialogRodape>
          <Button variant="secundaria" disabled={salvar.isPending} onClick={aoFechar}>
            Cancelar
          </Button>
          <Button type="submit" carregando={salvar.isPending} disabled={!limpo}>
            {cargo ? 'Salvar' : 'Criar cargo'}
          </Button>
        </DialogRodape>
      </form>
    </DialogContent>
  )
}

/** Grupo de permissões: o `ver` é o interruptor do grupo; sem ele, as ações ficam desligadas. */
function GrupoEditor({
  grupo,
  chaves,
  aoMudar,
}: {
  grupo: GrupoPermissoes
  chaves: readonly Chave[]
  aoMudar: (chave: Chave, ligada: boolean) => void
}) {
  const ver = grupo.ver
  const liberado = ver === null || chaves.includes(ver)
  const acoes = grupo.chaves.filter((c) => c !== ver)
  return (
    <div role="group" aria-label={grupo.nome} className="rounded-ui border border-borda">
      <div className="flex min-h-11 items-center justify-between gap-3 px-3">
        <span className="text-sm font-medium">{grupo.nome}</span>
        {ver ? <Switch checked={liberado} onCheckedChange={(v) => aoMudar(ver, v)} aria-label={ROTULOS[ver]} /> : null}
      </div>
      <ul className="grid gap-x-4 border-t border-borda px-3 py-2 sm:grid-cols-2">
        {acoes.map((c) => (
          <li key={c}>
            <label
              className={
                liberado
                  ? 'flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-texto'
                  : 'flex min-h-9 items-center gap-2 text-[13px] text-texto-3'
              }
            >
              <Checkbox
                checked={liberado && chaves.includes(c)}
                disabled={!liberado}
                onCheckedChange={(v) => aoMudar(c, v === true)}
                aria-describedby={DICAS[c] ? `dica-${c}` : undefined}
              />
              {ROTULOS[c]}
            </label>
            {DICAS[c] ? (
              <p id={`dica-${c}`} className="pb-1 pl-6 text-xs text-texto-3">
                {DICAS[c]}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Uma escolha de alcance (funis ou leads): opções em cartão, uma por linha. */
function EscolhaAlcance<V extends string>({
  titulo,
  id,
  valor,
  opcoes,
  rotulos,
  aoMudar,
  dica,
}: {
  titulo: string
  id: string
  valor: V
  opcoes: readonly V[]
  rotulos: Record<V, { rotulo: string; descricao: string }>
  aoMudar: (v: V) => void
  dica?: string
}) {
  return (
    <div className="flex flex-col gap-2">
      <p id={`${id}-titulo`} className="text-[13px] font-medium">
        {titulo}
      </p>
      <RadioGroup
        value={valor}
        onValueChange={(v) => aoMudar(v as V)}
        aria-labelledby={`${id}-titulo`}
        aria-describedby={dica ? `${id}-dica` : undefined}
      >
        {opcoes.map((o) => (
          <OpcaoRadio key={o} valor={o} id={`${id}-${o}`} rotulo={rotulos[o].rotulo} descricao={rotulos[o].descricao} />
        ))}
      </RadioGroup>
      {dica ? (
        <p id={`${id}-dica`} className="text-xs text-texto-3">
          {dica}
        </p>
      ) : null}
    </div>
  )
}
