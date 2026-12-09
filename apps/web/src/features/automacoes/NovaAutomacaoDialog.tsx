import { useId, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { FolderPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { AvisoErro, Campo, Input } from '@/components/ui/input'
import { OpcaoRadio, RadioGroup } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ApiError, mensagemDeErro } from '@/lib/api'
import { GATILHOS } from './catalogo'
import { useCriarAutomacao, useCriarGrupo } from './hooks'
import type { GrupoAutomacao, TipoGatilho } from './tipos'

const SEM_GRUPO = '__sem__'

export function NovaAutomacaoDialog({
  aberto,
  aoMudar,
  grupos,
  grupoInicial = null,
}: {
  aberto: boolean
  aoMudar: (v: boolean) => void
  grupos: GrupoAutomacao[]
  grupoInicial?: string | null
}) {
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      {aberto ? (
        <DialogContent titulo="Nova automação" largura="lg">
          <Formulario grupos={grupos} grupoInicial={grupoInicial} aoFechar={() => aoMudar(false)} />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

function Formulario({
  grupos,
  grupoInicial,
  aoFechar,
}: {
  grupos: GrupoAutomacao[]
  grupoInicial: string | null
  aoFechar: () => void
}) {
  const base = useId()
  const navigate = useNavigate()
  const criar = useCriarAutomacao()
  const [nome, setNome] = useState('')
  const [gatilho, setGatilho] = useState<TipoGatilho | ''>('')
  const [grupoId, setGrupoId] = useState<string | null>(grupoInicial)
  const [tentou, setTentou] = useState(false)
  const [erroApi, setErroApi] = useState<string | null>(null)

  const erroNome = tentou && !nome.trim() ? 'Dê um nome' : null
  const erroGatilho = tentou && !gatilho ? 'Escolha um gatilho' : null

  function enviar(e: FormEvent) {
    e.preventDefault()
    setTentou(true)
    setErroApi(null)
    if (!nome.trim() || !gatilho) return
    criar.mutate(
      { nome: nome.trim(), gatilho: { tipo: gatilho }, grupoId },
      {
        onSuccess: (a) => {
          aoFechar()
          navigate(`/automacoes/${a.id}`)
        },
        onError: (err) => setErroApi(mensagemDeErro(err)),
      },
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
      <Campo rotulo="Nome" htmlFor={`${base}-nome`} erro={erroNome}>
        <Input
          id={`${base}-nome`}
          autoFocus
          maxLength={120}
          value={nome}
          placeholder="Ex.: Boas-vindas do lead novo"
          aria-invalid={Boolean(erroNome) || undefined}
          aria-describedby={erroNome ? `${base}-nome-erro` : undefined}
          onChange={(e) => setNome(e.target.value)}
        />
      </Campo>

      <fieldset className="flex flex-col gap-1.5" aria-describedby={erroGatilho ? `${base}-gatilho-erro` : undefined}>
        <legend className="mb-1.5 text-[13px] font-medium leading-5">Gatilho</legend>
        <RadioGroup
          value={gatilho}
          onValueChange={(v) => setGatilho(v as TipoGatilho)}
          className="grid gap-2 sm:grid-cols-2"
          aria-label="Gatilho"
        >
          {GATILHOS.map((g) => (
            <OpcaoRadio key={g.tipo} valor={g.tipo} id={`${base}-g-${g.tipo}`} rotulo={g.rotulo} descricao={g.descricao} />
          ))}
        </RadioGroup>
        {erroGatilho ? (
          <p id={`${base}-gatilho-erro`} role="alert" className="text-xs text-perigo-texto">
            {erroGatilho}
          </p>
        ) : null}
      </fieldset>

      <SeletorGrupo grupos={grupos} valor={grupoId} aoMudar={setGrupoId} id={`${base}-grupo`} />

      <AvisoErro texto={erroApi} />

      <DialogRodape>
        <Button variant="secundaria" onClick={aoFechar} disabled={criar.isPending}>
          Cancelar
        </Button>
        <Button type="submit" carregando={criar.isPending}>
          Criar
        </Button>
      </DialogRodape>
    </form>
  )
}

/** Grupo opcional, com "Criar grupo" inline (nome único na conta). */
export function SeletorGrupo({
  grupos,
  valor,
  aoMudar,
  id,
}: {
  grupos: GrupoAutomacao[]
  valor: string | null
  aoMudar: (v: string | null) => void
  id: string
}) {
  const criarGrupo = useCriarGrupo()
  const [criando, setCriando] = useState(false)
  const [nome, setNome] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [criados, setCriados] = useState<GrupoAutomacao[]>([])
  const todos = [...grupos, ...criados.filter((c) => !grupos.some((g) => g.id === c.id))].sort((a, b) =>
    a.nome.localeCompare(b.nome, 'pt-BR'),
  )

  function criar() {
    const limpo = nome.trim()
    if (!limpo) {
      setErro('Dê um nome ao grupo')
      return
    }
    if (todos.some((g) => g.nome.trim().toLocaleLowerCase('pt-BR') === limpo.toLocaleLowerCase('pt-BR'))) {
      setErro('Já existe um grupo com esse nome')
      return
    }
    setErro(null)
    criarGrupo.mutate(limpo, {
      onSuccess: (g) => {
        setCriados((c) => [...c, g])
        aoMudar(g.id)
        setCriando(false)
        setNome('')
      },
      onError: (e) =>
        setErro(e instanceof ApiError && e.codigo === 'grupo_duplicado' ? 'Já existe um grupo com esse nome' : mensagemDeErro(e)),
    })
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium leading-5">
          Grupo <span className="font-normal text-texto-3">(opcional)</span>
        </label>
        {!criando ? (
          <Button variant="link" tamanho="sm" className="text-[13px]" onClick={() => setCriando(true)}>
            <FolderPlus /> Criar grupo
          </Button>
        ) : null}
      </div>
      {criando ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-2">
            <Input
              autoFocus
              aria-label="Nome do novo grupo"
              placeholder="Nome do grupo"
              maxLength={60}
              value={nome}
              aria-invalid={Boolean(erro) || undefined}
              aria-describedby={erro ? `${id}-erro` : undefined}
              onChange={(e) => setNome(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  criar()
                }
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  setCriando(false)
                  setErro(null)
                }
              }}
            />
            <Button variant="secundaria" onClick={() => {
                setCriando(false)
                setErro(null)
              }} disabled={criarGrupo.isPending}>
              Cancelar
            </Button>
            <Button variant="secundaria" onClick={criar} carregando={criarGrupo.isPending}>
              Criar
            </Button>
          </div>
          {erro ? (
            <p id={`${id}-erro`} role="alert" className="text-xs text-perigo-texto">
              {erro}
            </p>
          ) : null}
        </div>
      ) : (
        <Select value={valor ?? SEM_GRUPO} onValueChange={(v) => aoMudar(v === SEM_GRUPO ? null : v)}>
          <SelectTrigger id={id}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SEM_GRUPO}>Sem grupo</SelectItem>
            {todos.length > 0 ? <SelectSeparator /> : null}
            {todos.map((g) => (
              <SelectItem key={g.id} value={g.id}>
                {g.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  )
}
