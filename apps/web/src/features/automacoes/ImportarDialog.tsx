import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { FileJson, TriangleAlert, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { AvisoErro } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { mensagemDeErro } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useMembros } from '../config/hooks'
import { useConexoes } from '../conexoes/hooks'
import { useFunis } from '../funil/hooks-funis'
import { useTags } from '../tags/hooks'
import {
  lerArquivoJson,
  useAnalisarImportacao,
  useImportarAutomacoes,
  type AnaliseImportacao,
  type Correspondencias,
  type ReferenciaImportacao,
  type TipoReferencia,
} from './hooks'

const CRIAR = '__criar__'
const VAZIO = '__vazio__'

const ROTULO_FORMATO = { atendy: 'Atendy', datacrazy: 'DataCrazy' } as const

export function ImportarDialog({ aberto, aoMudar }: { aberto: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      {aberto ? (
        <DialogContent
          titulo="Importar automações"
          descricao="Arquivo exportado do Atendy ou do DataCrazy. As automações entram como rascunho, desligadas."
          largura="xl"
        >
          <Importacao aoFechar={() => aoMudar(false)} />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

function Importacao({ aoFechar }: { aoFechar: () => void }) {
  const navigate = useNavigate()
  const entrada = useRef<HTMLInputElement>(null)
  const analisar = useAnalisarImportacao()
  const importar = useImportarAutomacoes()
  const [arquivo, setArquivo] = useState<{ nome: string; dados: unknown } | null>(null)
  const [analise, setAnalise] = useState<AnaliseImportacao | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [escolhas, setEscolhas] = useState<Correspondencias>({})

  async function escolher(f: File) {
    setErro(null)
    setAnalise(null)
    try {
      const dados = await lerArquivoJson(f)
      const r = await analisar.mutateAsync(dados)
      setArquivo({ nome: f.name, dados })
      setAnalise(r)
      setEscolhas(Object.fromEntries(r.referencias.map((x) => [x.chave, x.sugestao])))
    } catch (e) {
      setArquivo(null)
      setErro(mensagemDeErro(e))
    }
  }

  function confirmar() {
    if (!arquivo || !analise) return
    setErro(null)
    importar.mutate(
      { arquivo: arquivo.dados, correspondencias: escolhas },
      {
        onSuccess: ({ ids }) => {
          const n = ids.length
          toast.success(n === 1 ? 'Automação importada como rascunho' : `${n} automações importadas como rascunho`, {
            ...(n === 1 ? { action: { label: 'Abrir', onClick: () => navigate(`/automacoes/${ids[0]}`) } } : {}),
          })
          aoFechar()
        },
        onError: (e) => setErro(mensagemDeErro(e)),
      },
    )
  }

  const total = analise?.automacoes.length ?? 0
  return (
    <div className="flex flex-col gap-4">
      <input
        ref={entrada}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="arquivo-importacao"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void escolher(f)
        }}
      />

      {analise && arquivo ? (
        <div className="flex items-center gap-3 rounded-ui border border-borda px-3 py-2.5">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-ui bg-primaria-suave text-primaria-traco">
            <FileJson className="size-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium">{arquivo.nome}</p>
            <p className="text-xs text-texto-2">
              {ROTULO_FORMATO[analise.formato]} · {total} {total === 1 ? 'automação' : 'automações'}
              {analise.automacoes.length === 1 ? ` · ${analise.automacoes[0]!.nome}` : ''}
            </p>
          </div>
          <Button variant="fantasma" tamanho="sm" onClick={() => entrada.current?.click()} disabled={importar.isPending}>
            Trocar arquivo
          </Button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => entrada.current?.click()}
          disabled={analisar.isPending}
          className="flex h-28 flex-col items-center justify-center gap-1.5 rounded-cartao border border-dashed border-borda-forte bg-superficie-2 text-[13px] text-texto-2 hover:border-primaria-traco hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco disabled:opacity-60"
        >
          <Upload className="size-5 text-texto-3" aria-hidden />
          <span className="font-medium text-texto">{analisar.isPending ? 'Lendo o arquivo…' : 'Escolher arquivo .json'}</span>
          <span className="text-xs text-texto-3">Até 900 KB</span>
        </button>
      )}

      <AvisoErro texto={erro} />

      {analise ? (
        <Correspondencia analise={analise} escolhas={escolhas} aoEscolher={(chave, v) => setEscolhas((e) => ({ ...e, [chave]: v }))} />
      ) : null}

      <DialogRodape>
        <Button variant="secundaria" onClick={aoFechar} disabled={importar.isPending}>
          Cancelar
        </Button>
        <Button onClick={confirmar} disabled={!analise || importar.isPending} carregando={importar.isPending}>
          {total > 1 ? `Importar ${total} automações` : 'Importar'}
        </Button>
      </DialogRodape>
    </div>
  )
}

const TITULOS: Record<TipoReferencia, string> = {
  etapa: 'Etapas',
  membro: 'Atendentes',
  conexao: 'Conexão',
  tag: 'Tags',
}

const DICAS: Record<TipoReferencia, string> = {
  etapa: 'Escolha uma etapa daqui ou crie (o funil também, se não existir).',
  membro: 'Vazio: escolha depois no editor, antes de publicar.',
  conexao: 'Vazio = qualquer conexão.',
  tag: 'Escolha uma tag daqui ou crie.',
}

/** Tela de correspondência: para cada registro citado no arquivo, um daqui, "Criar" ou vazio. */
export function Correspondencia({
  analise,
  escolhas,
  aoEscolher,
}: {
  analise: AnaliseImportacao
  escolhas: Correspondencias
  aoEscolher: (chave: string, valor: string | null) => void
}) {
  const porTipo = useMemo(() => {
    const m = new Map<TipoReferencia, ReferenciaImportacao[]>()
    for (const r of analise.referencias) m.set(r.tipo, [...(m.get(r.tipo) ?? []), r])
    return m
  }, [analise.referencias])
  const ordem: TipoReferencia[] = ['etapa', 'membro', 'conexao', 'tag']

  return (
    <div className="flex flex-col gap-4">
      {analise.referencias.length === 0 ? (
        <p className="text-[13px] text-texto-2">O arquivo não cita etapas, atendentes, conexões nem tags.</p>
      ) : null}
      {ordem.map((tipo) => {
        const itens = porTipo.get(tipo)
        if (!itens?.length) return null
        return (
          <Secao key={tipo} titulo={TITULOS[tipo]} dica={DICAS[tipo]}>
            {itens.map((r) => (
              <LinhaCorrespondencia
                key={r.chave}
                item={r}
                valor={escolhas[r.chave] ?? null}
                podeCriar={tipo === 'etapa' ? analise.podeCriar.etapa : tipo === 'tag' ? analise.podeCriar.tag : false}
                aoMudar={(v) => aoEscolher(r.chave, v)}
              />
            ))}
          </Secao>
        )
      })}
      {analise.avisos.length > 0 ? (
        <section aria-label="O que foi ignorado" className="rounded-ui border border-aviso-borda bg-aviso-suave px-3 py-2.5">
          <h3 className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-aviso-texto">
            <TriangleAlert className="size-4" aria-hidden /> O que foi ignorado
          </h3>
          <ul className="flex list-disc flex-col gap-0.5 pl-5 text-xs text-aviso-texto">
            {analise.avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

function Secao({ titulo, dica, children }: { titulo: string; dica: string; children: ReactNode }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-texto-3">{titulo}</h3>
        <p className="text-xs text-texto-3">{dica}</p>
      </div>
      <ul className="divide-y divide-borda rounded-ui border border-borda">{children}</ul>
    </section>
  )
}

function LinhaCorrespondencia({
  item,
  valor,
  podeCriar,
  aoMudar,
}: {
  item: ReferenciaImportacao
  valor: string | null
  podeCriar: boolean
  aoMudar: (v: string | null) => void
}) {
  const rotulo = item.tipo === 'etapa' ? `${item.funil} › ${item.nome}` : item.nome
  const atual = valor === 'criar' ? CRIAR : valor ?? VAZIO
  const vazio = atual === VAZIO
  const vazioEhErro = vazio && (item.tipo === 'etapa' || item.tipo === 'membro' || item.tipo === 'tag')
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_minmax(0,280px)] items-center gap-3 px-3 py-2 max-sm:grid-cols-1">
      <div className="min-w-0">
        <p className="truncate text-[13px] font-medium" title={rotulo}>
          {rotulo}
        </p>
        <p className="text-xs text-texto-3">
          {item.usos === 1 ? 'Usada em 1 passo' : `Usada em ${item.usos} passos`}
          {vazioEhErro ? <span className="text-perigo-texto"> · fica com erro no editor</span> : null}
        </p>
      </div>
      <Select value={atual} onValueChange={(v) => aoMudar(v === CRIAR ? 'criar' : v === VAZIO ? null : v)}>
        <SelectTrigger aria-label={`Correspondência de ${rotulo}`} className={cn('h-8 text-[13px]', vazioEhErro && 'border-perigo-traco')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <Opcoes item={item} podeCriar={podeCriar} />
        </SelectContent>
      </Select>
    </li>
  )
}

function Opcoes({ item, podeCriar }: { item: ReferenciaImportacao; podeCriar: boolean }) {
  const { data: funis = [] } = useFunis()
  const { data: tags = [] } = useTags()
  const { data: membros = [] } = useMembros()
  const { data: conexoes = [] } = useConexoes()
  const vazio = item.tipo === 'conexao' ? 'Qualquer conexão' : 'Deixar vazio'
  return (
    <>
      {podeCriar ? (
        <SelectItem value={CRIAR}>{item.tipo === 'etapa' ? `Criar “${item.nome}” em ${item.funil}` : `Criar a tag “${item.nome}”`}</SelectItem>
      ) : null}
      <SelectItem value={VAZIO}>{vazio}</SelectItem>
      <SelectSeparator />
      {item.tipo === 'etapa'
        ? funis.map((f) => (
            <SelectGroup key={f.id}>
              <SelectLabel>{f.nome}</SelectLabel>
              {f.etapas.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.nome}
                </SelectItem>
              ))}
            </SelectGroup>
          ))
        : (item.tipo === 'tag'
            ? tags.map((t) => ({ id: t.id, nome: t.nome }))
            : item.tipo === 'membro'
              ? membros.map((m) => ({ id: m.usuario_id, nome: m.nome }))
              : conexoes.map((c) => ({ id: c.id, nome: c.nome }))
          ).map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.nome}
            </SelectItem>
          ))}
    </>
  )
}
