import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { RadioGroup as R } from 'radix-ui'
import { FileText, Image as IconeImagem, Loader2, Paperclip, Plus, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input, Textarea } from '@/components/ui/input'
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
import { Switch } from '@/components/ui/switch'
import { mensagemDeErro } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { useMembros } from '../../config/hooks'
import { useConexoes } from '../../conexoes/hooks'
import { useFunis } from '../../funil/hooks-funis'
import { useTags } from '../../tags/hooks'
import { GATILHOS, ROTULO_MOTIVO, ROTULO_TESTE, configGatilhoPadrao } from '../catalogo'
import { enviarMidia } from '../hooks'
import { erroEspera, normalizarComparacao } from '../resumo'
import {
  MAX_OPCOES_MENU,
  MAX_PALAVRA_CHAVE,
  MAX_RODIZIO,
  MAX_TEXTO_OPCAO,
  MAX_TEXTO,
  MAX_TEXTO_SEM_NOME,
  MOTIVOS_MOVIMENTO,
  type Config,
  type Midia,
  type TipoGatilho,
  type TipoNo,
  opcoesDoMenu,
} from '../tipos'

type PropsForm = { config: Config; aoMudar: (config: Config) => void }

const QUALQUER = '__qualquer__'

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined)

/** Rótulo + controle + erro/dica, para os formulários do painel. */
export function CampoPainel({
  rotulo,
  htmlFor,
  erro,
  dica,
  children,
}: {
  rotulo: string
  htmlFor?: string
  erro?: string | null
  dica?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium leading-5">
        {rotulo}
      </label>
      {children}
      {erro ? (
        <p role="alert" id={htmlFor ? `${htmlFor}-erro` : undefined} className="text-xs text-perigo-texto">
          {erro}
        </p>
      ) : dica ? (
        <p className="text-xs text-texto-3">{dica}</p>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Seletores de registros da conta
// ---------------------------------------------------------------------------

export function SeletorEtapa({ id, valor, aoMudar }: { id: string; valor: string | undefined; aoMudar: (v: string) => void }) {
  const { data: funis = [] } = useFunis()
  const existe = Boolean(valor && funis.some((f) => f.etapas.some((e) => e.id === valor)))
  const quebrada = Boolean(valor) && !existe && funis.length > 0
  return (
    <Select value={existe ? valor : ''} onValueChange={aoMudar}>
      <SelectTrigger id={id} aria-invalid={quebrada || undefined} className={cn(quebrada && 'border-perigo-traco')}>
        <SelectValue placeholder={quebrada ? 'Etapa excluída: escolha outra' : 'Escolha a etapa'} />
      </SelectTrigger>
      <SelectContent>
        {funis.map((f, i) => (
          <SelectGroup key={f.id}>
            {i > 0 ? <SelectSeparator /> : null}
            <SelectLabel>{f.nome}</SelectLabel>
            {f.etapas.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.nome}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}

function SeletorSimples({
  id,
  valor,
  aoMudar,
  opcoes,
  placeholder,
  quebrado,
  opcional,
}: {
  id: string
  valor: string | undefined
  aoMudar: (v: string | null) => void
  opcoes: { valor: string; rotulo: string }[]
  placeholder: string
  quebrado: string
  /** Rótulo da opção "nenhum" (ex.: "Qualquer conexão"). */
  opcional?: string
}) {
  const existe = Boolean(valor && opcoes.some((o) => o.valor === valor))
  const eQuebrado = Boolean(valor) && !existe
  const atual = existe ? valor! : opcional && !valor ? QUALQUER : ''
  return (
    <Select value={atual} onValueChange={(v) => aoMudar(v === QUALQUER ? null : v)}>
      <SelectTrigger id={id} aria-invalid={eQuebrado || undefined} className={cn(eQuebrado && 'border-perigo-traco')}>
        <SelectValue placeholder={eQuebrado ? quebrado : placeholder} />
      </SelectTrigger>
      <SelectContent>
        {opcional ? (
          <>
            <SelectItem value={QUALQUER}>{opcional}</SelectItem>
            {opcoes.length ? <SelectSeparator /> : null}
          </>
        ) : null}
        {opcoes.map((o) => (
          <SelectItem key={o.valor} value={o.valor}>
            {o.rotulo}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function SeletorTag({
  id,
  valor,
  aoMudar,
  opcional,
}: {
  id: string
  valor: string | undefined
  aoMudar: (v: string | null) => void
  opcional?: string
}) {
  const { data: tags = [], isPending } = useTags()
  return (
    <SeletorSimples
      id={id}
      valor={isPending ? undefined : valor}
      aoMudar={aoMudar}
      opcoes={tags.map((t) => ({ valor: t.id, rotulo: t.nome }))}
      placeholder={tags.length || isPending ? 'Escolha a tag' : 'Nenhuma tag criada'}
      quebrado="Tag excluída: escolha outra"
      opcional={opcional}
    />
  )
}

function SeletorMembro({ id, valor, aoMudar }: { id: string; valor: string | undefined; aoMudar: (v: string | null) => void }) {
  const { data: membros = [], isPending } = useMembros()
  return (
    <SeletorSimples
      id={id}
      valor={isPending ? undefined : valor}
      aoMudar={aoMudar}
      opcoes={membros.map((m) => ({ valor: m.usuario_id, rotulo: m.nome }))}
      placeholder="Escolha a pessoa"
      quebrado="Pessoa removida: escolha outra"
    />
  )
}

function SeletorConexao({ id, valor, aoMudar }: { id: string; valor: string | undefined; aoMudar: (v: string | null) => void }) {
  const { data: conexoes = [], isPending } = useConexoes()
  return (
    <SeletorSimples
      id={id}
      valor={isPending ? undefined : valor}
      aoMudar={aoMudar}
      opcoes={conexoes.map((c) => ({ valor: c.id, rotulo: c.nome }))}
      placeholder="Qualquer conexão"
      quebrado="Conexão excluída: escolha outra"
      opcional="Qualquer conexão"
    />
  )
}

/** Checkbox com rótulo clicável (alvo de 32 px). */
function OpcaoMarcar({
  id,
  marcado,
  aoMudar,
  rotulo,
  dica,
  desabilitado,
}: {
  id: string
  marcado: boolean
  aoMudar: (v: boolean) => void
  rotulo: string
  dica?: string
  desabilitado?: boolean
}) {
  return (
    <div className="flex min-h-8 items-start gap-2.5 py-1">
      <Checkbox id={id} checked={marcado} onCheckedChange={(v) => aoMudar(v === true)} disabled={desabilitado} className="mt-0.5" />
      <label htmlFor={id} className={cn('min-w-0 text-[13px] leading-5', desabilitado && 'opacity-60')}>
        {rotulo}
        {dica ? <span className="block text-xs leading-4 text-texto-3">{dica}</span> : null}
      </label>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Gatilho
// ---------------------------------------------------------------------------

export function FormGatilho({ config, aoMudar }: PropsForm) {
  const base = useId()
  const tipo = config.tipo as TipoGatilho | undefined
  return (
    <div className="flex flex-col gap-4">
      <CampoPainel rotulo="Quando" htmlFor={`${base}-tipo`}>
        <Select value={tipo ?? ''} onValueChange={(v) => aoMudar(configGatilhoPadrao(v as TipoGatilho))}>
          <SelectTrigger id={`${base}-tipo`}>
            <SelectValue placeholder="Escolha o gatilho" />
          </SelectTrigger>
          <SelectContent>
            {GATILHOS.map((g) => (
              <SelectItem key={g.tipo} value={g.tipo}>
                {g.rotulo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-texto-3">{GATILHOS.find((g) => g.tipo === tipo)?.descricao}</p>
      </CampoPainel>

      {tipo === 'lead_entrou_etapa' ? (
        <>
          <CampoPainel rotulo="Etapa" htmlFor={`${base}-etapa`} erro={!str(config.etapaId) ? 'Escolha a etapa' : null}>
            <SeletorEtapa id={`${base}-etapa`} valor={str(config.etapaId)} aoMudar={(etapaId) => aoMudar({ ...config, etapaId })} />
          </CampoPainel>
          <Motivos config={config} aoMudar={aoMudar} />
        </>
      ) : null}

      {tipo === 'lead_novo' || tipo === 'mensagem_recebida' ? (
        <CampoPainel rotulo="Conexão" htmlFor={`${base}-conexao`}>
          <SeletorConexao
            id={`${base}-conexao`}
            valor={str(config.conexaoId)}
            aoMudar={(conexaoId) => aoMudar(semVazios({ ...config, conexaoId }))}
          />
        </CampoPainel>
      ) : null}

      {tipo === 'mensagem_recebida' ? (
        <CampoPainel rotulo="Palavra-chave" htmlFor={`${base}-palavra`} dica="Opcional. A mensagem precisa conter o texto; maiúsculas não importam.">
          <Input
            id={`${base}-palavra`}
            maxLength={MAX_PALAVRA_CHAVE}
            placeholder="Ex.: orçamento"
            value={str(config.palavraChave) ?? ''}
            onChange={(e) => aoMudar(semVazios({ ...config, palavraChave: e.target.value }))}
          />
        </CampoPainel>
      ) : null}

      {tipo === 'tag_aplicada' ? (
        <CampoPainel rotulo="Tag" htmlFor={`${base}-tag`} erro={!str(config.tagId) ? 'Escolha a tag' : null}>
          <SeletorTag id={`${base}-tag`} valor={str(config.tagId)} aoMudar={(tagId) => aoMudar({ ...config, tagId: tagId ?? undefined })} />
        </CampoPainel>
      ) : null}


    </div>
  )
}

/** Remove chaves com string vazia ou null (a config fica só com o que foi escolhido). */
function semVazios(c: Config): Config {
  const r: Config = {}
  for (const [k, v] of Object.entries(c)) if (v !== null && v !== undefined && v !== '') r[k] = v
  return r
}

function Motivos({ config, aoMudar }: PropsForm) {
  const base = useId()
  const lista = Array.isArray(config.motivos) && config.motivos.length > 0 ? (config.motivos as string[]) : [...MOTIVOS_MOVIMENTO]
  function alternar(m: string, v: boolean) {
    const nova = v ? [...lista, m] : lista.filter((x) => x !== m)
    const ordenada = MOTIVOS_MOVIMENTO.filter((x) => nova.includes(x))
    const { motivos: _antigo, ...resto } = config
    aoMudar(ordenada.length === MOTIVOS_MOVIMENTO.length ? resto : { ...resto, motivos: ordenada })
  }
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-1 text-[13px] font-medium leading-5">Como entrou</legend>
      {MOTIVOS_MOVIMENTO.map((m) => (
        <OpcaoMarcar
          key={m}
          id={`${base}-${m}`}
          marcado={lista.includes(m)}
          desabilitado={lista.length === 1 && lista.includes(m)}
          aoMudar={(v) => alternar(m, v)}
          rotulo={ROTULO_MOTIVO[m] ?? m}
        />
      ))}
    </fieldset>
  )
}

// ---------------------------------------------------------------------------
// Enviar mensagem
// ---------------------------------------------------------------------------

const VARIAVEIS = [
  { valor: '{{nome}}', rotulo: 'Nome' },
  { valor: '{{primeiro_nome}}', rotulo: 'Primeiro nome' },
  { valor: '{{responsavel}}', rotulo: 'Responsável' },
]

const TIPOS_MENSAGEM = [
  { valor: 'texto', rotulo: 'Texto' },
  { valor: 'imagem', rotulo: 'Imagem' },
  { valor: 'documento', rotulo: 'Documento' },
] as const

export function FormEnviarMensagem({ config, aoMudar }: PropsForm) {
  const base = useId()
  const area = useRef<HTMLTextAreaElement>(null)
  const tipo = (config.tipo as string) ?? 'texto'
  const texto = typeof config.texto === 'string' ? config.texto : ''
  const midia = (config.midia as Midia | null | undefined) ?? null
  const comMidia = tipo === 'imagem' || tipo === 'documento'
  const tamanho = texto.length
  // Vazio só vira erro depois que a pessoa passou pelo campo (o passo recém-criado não nasce vermelho).
  const [tocado, setTocado] = useState(false)
  const erroTexto =
    tipo === 'texto' && !texto.trim() && tocado ? 'Escreva o texto da mensagem' : tamanho > MAX_TEXTO ? 'Texto longo demais' : null

  function inserir(variavel: string) {
    const el = area.current
    const inicio = el?.selectionStart ?? texto.length
    const fim = el?.selectionEnd ?? texto.length
    const novo = texto.slice(0, inicio) + variavel + texto.slice(fim)
    aoMudar({ ...config, texto: novo })
    requestAnimationFrame(() => {
      if (!el) return
      el.focus()
      const pos = inicio + variavel.length
      el.setSelectionRange(pos, pos)
    })
  }

  function mudarTipo(v: string) {
    if (v === tipo) return
    if (v === 'texto') {
      const { midia: _m, ...resto } = config
      aoMudar({ ...resto, tipo: v })
    } else {
      aoMudar({ ...config, tipo: v, midia: midia && tipoDaMidia(midia) === v ? midia : null })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span id={`${base}-tipo`} className="text-[13px] font-medium leading-5">
          Tipo
        </span>
        <R.Root
          value={tipo}
          onValueChange={mudarTipo}
          aria-labelledby={`${base}-tipo`}
          className="grid grid-cols-3 gap-1 rounded-ui bg-hover p-1"
        >
          {TIPOS_MENSAGEM.map((t) => (
            <R.Item
              key={t.valor}
              value={t.valor}
              className="h-7 rounded-[6px] text-[13px] font-medium text-texto-2 transition-colors hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco data-[state=checked]:bg-superficie data-[state=checked]:text-texto data-[state=checked]:shadow-ui pointer-coarse:h-10"
            >
              {t.rotulo}
            </R.Item>
          ))}
        </R.Root>
      </div>

      {comMidia ? (
        <UploadMidia
          tipo={tipo as 'imagem' | 'documento'}
          midia={midia}
          faltando={str(config.arquivoFaltando)}
          aoMudar={(m) => {
            const { arquivoFaltando: _f, ...resto } = config
            aoMudar({ ...(m ? resto : config), midia: m })
          }}
        />
      ) : null}

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`${base}-texto`} className="text-[13px] font-medium leading-5">
            {comMidia ? 'Legenda' : 'Mensagem'}
          </label>
          <span
            className={cn(
              'text-xs tabular-nums',
              tamanho > MAX_TEXTO ? 'font-medium text-perigo-texto' : tamanho > MAX_TEXTO * 0.9 ? 'text-aviso-texto' : 'text-texto-3',
            )}
            aria-label={`${tamanho} de ${MAX_TEXTO} caracteres`}
          >
            {tamanho}/{MAX_TEXTO}
          </span>
        </div>
        <Textarea
          ref={area}
          id={`${base}-texto`}
          rows={6}
          value={texto}
          placeholder={comMidia ? 'Opcional' : 'Olá, {{primeiro_nome}}! Recebemos sua mensagem.'}
          aria-invalid={Boolean(erroTexto) || undefined}
          aria-describedby={erroTexto ? `${base}-texto-erro` : undefined}
          onChange={(e) => aoMudar({ ...config, texto: e.target.value })}
          onBlur={() => setTocado(true)}
          className="resize-y text-[13px] leading-5"
        />
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Inserir variável">
          {VARIAVEIS.map((v) => (
            <button
              key={v.valor}
              type="button"
              onClick={() => inserir(v.valor)}
              className="inline-flex h-7 items-center rounded-full border border-borda bg-superficie px-2.5 font-mono text-[11px] text-texto-2 hover:border-borda-forte hover:bg-superficie-2 hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco pointer-coarse:h-10"
              aria-label={`Inserir ${v.rotulo}`}
              title={`Inserir ${v.rotulo}`}
            >
              {v.valor}
            </button>
          ))}
        </div>
        {erroTexto ? (
          <p id={`${base}-texto-erro`} role="alert" className="text-xs text-perigo-texto">
            {erroTexto}
          </p>
        ) : null}
      </div>

      <CampoPainel
        rotulo="Texto sem nome"
        htmlFor={`${base}-sem-nome`}
        dica="Usado no lugar de {{nome}} e {{primeiro_nome}} quando o lead não tem nome."
      >
        <Input
          id={`${base}-sem-nome`}
          maxLength={MAX_TEXTO_SEM_NOME}
          placeholder="Ex.: cliente"
          value={str(config.textoSemNome) ?? ''}
          onChange={(e) => aoMudar({ ...config, textoSemNome: e.target.value })}
        />
      </CampoPainel>

      <div className="flex items-start justify-between gap-3 rounded-ui border border-borda px-3 py-2.5">
        <label htmlFor={`${base}-horario`} className="min-w-0 text-[13px] leading-5">
          Só enviar em horário comercial
          <span className="block text-xs leading-4 text-texto-3">Fora do horário, espera abrir.</span>
        </label>
        <Switch
          id={`${base}-horario`}
          checked={config.soHorarioComercial !== false}
          onCheckedChange={(v) => aoMudar({ ...config, soHorarioComercial: v })}
          className="mt-0.5"
        />
      </div>
    </div>
  )
}

function tipoDaMidia(m: Midia): 'imagem' | 'documento' {
  return m.mime.startsWith('image/') ? 'imagem' : 'documento'
}

const ACEITA_IMAGEM = 'image/jpeg,image/png,image/webp,image/gif'

type EstadoUpload = { tipo: 'ocioso' } | { tipo: 'enviando'; nome: string } | { tipo: 'falhou'; nome: string; erro: string; arquivo: File }

function UploadMidia({
  tipo,
  midia,
  faltando,
  aoMudar,
}: {
  tipo: 'imagem' | 'documento'
  midia: Midia | null
  /** Nome do arquivo que veio de uma importação sem o arquivo (precisa ser escolhido de novo). */
  faltando?: string
  aoMudar: (m: Midia | null) => void
}) {
  const entrada = useRef<HTMLInputElement>(null)
  const [estado, setEstado] = useState<EstadoUpload>({ tipo: 'ocioso' })
  const previa = usePreviaMidia(tipo === 'imagem' ? midia?.path : undefined)

  async function enviar(arquivo: File) {
    setEstado({ tipo: 'enviando', nome: arquivo.name })
    try {
      const m = await enviarMidia(arquivo, tipo)
      aoMudar(m)
      setEstado({ tipo: 'ocioso' })
    } catch (e) {
      setEstado({ tipo: 'falhou', nome: arquivo.name, erro: mensagemDeErro(e), arquivo })
    }
  }

  const Icone = tipo === 'imagem' ? IconeImagem : FileText
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium leading-5">Arquivo</span>
      <input
        ref={entrada}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        accept={tipo === 'imagem' ? ACEITA_IMAGEM : undefined}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void enviar(f)
        }}
      />
      {estado.tipo === 'enviando' ? (
        <div role="status" className="flex h-12 items-center gap-2.5 rounded-ui border border-borda px-3 text-[13px]">
          <Loader2 className="size-4 shrink-0 animate-spin text-texto-3" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{estado.nome}</span>
          <span className="shrink-0 text-xs text-texto-3">Enviando…</span>
        </div>
      ) : estado.tipo === 'falhou' ? (
        <div role="alert" className="flex flex-col gap-2 rounded-ui border border-perigo-borda bg-perigo-suave px-3 py-2.5 text-[13px] text-perigo-texto">
          <span className="min-w-0 truncate">
            Não foi possível enviar {estado.nome}. {estado.erro}
          </span>
          <div className="flex gap-2">
            <Button variant="secundaria" tamanho="sm" onClick={() => void enviar(estado.arquivo)}>
              <RotateCcw /> Tentar de novo
            </Button>
            <Button variant="fantasma" tamanho="sm" onClick={() => entrada.current?.click()}>
              Outro arquivo
            </Button>
          </div>
        </div>
      ) : midia ? (
        <div className="flex items-center gap-2.5 rounded-ui border border-borda py-2 pl-2 pr-1.5">
          {previa ? (
            <img src={previa} alt="" className="size-10 shrink-0 rounded-[6px] object-cover" />
          ) : (
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-[6px] bg-hover text-texto-2">
              <Icone className="size-4" aria-hidden />
            </span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{midia.nome}</span>
            <span className="block text-xs text-sucesso-texto">Pronto</span>
          </span>
          <Button variant="fantasma" tamanho="sm" onClick={() => entrada.current?.click()}>
            Trocar
          </Button>
          <Button variant="fantasma" tamanho="icone-sm" aria-label="Remover arquivo" onClick={() => aoMudar(null)}>
            <X />
          </Button>
        </div>
      ) : (
        <Button variant="secundaria" className="h-12 justify-start gap-2 border-dashed" onClick={() => entrada.current?.click()}>
          <Paperclip /> {tipo === 'imagem' ? 'Escolher imagem' : 'Escolher documento'}
        </Button>
      )}
      {!midia && estado.tipo === 'ocioso' && faltando ? (
        <p role="alert" className="text-xs text-perigo-texto">
          Arquivo faltando: {faltando}. A importação não traz arquivos; escolha de novo.
        </p>
      ) : !midia && estado.tipo === 'ocioso' ? (
        <p className="text-xs text-texto-3">{tipo === 'imagem' ? 'JPEG, PNG, WebP ou GIF.' : 'PDF, planilha, texto ou outro arquivo.'}</p>
      ) : null}
    </div>
  )
}

/** URL assinada da imagem do fluxo (bucket privado; o admin lê `midias/{conta}/automacoes/`). */
function usePreviaMidia(path: string | undefined): string | null {
  const [url, setUrl] = useState<{ path: string; url: string } | null>(null)
  useEffect(() => {
    if (!path) return
    let vivo = true
    void supabase.storage
      .from('midias')
      .createSignedUrl(path, 3600)
      .then(({ data }) => {
        if (vivo && data?.signedUrl) setUrl({ path, url: data.signedUrl })
      })
    return () => {
      vivo = false
    }
  }, [path])
  return url && url.path === path ? url.url : null
}

// ---------------------------------------------------------------------------
// Demais nós
// ---------------------------------------------------------------------------

function FormEtapa({ config, aoMudar }: PropsForm) {
  const base = useId()
  return (
    <CampoPainel rotulo="Etapa de destino" htmlFor={`${base}-etapa`} dica="Qualquer funil · sem negócio aberto nele, cria um">
      <SeletorEtapa id={`${base}-etapa`} valor={str(config.etapaId)} aoMudar={(etapaId) => aoMudar({ ...config, etapaId })} />
    </CampoPainel>
  )
}

function FormTag({ config, aoMudar }: PropsForm) {
  const base = useId()
  return (
    <CampoPainel rotulo="Tag" htmlFor={`${base}-tag`}>
      <SeletorTag id={`${base}-tag`} valor={str(config.tagId)} aoMudar={(tagId) => aoMudar({ ...config, tagId: tagId ?? undefined })} />
    </CampoPainel>
  )
}

function FormResponsavel({ config, aoMudar }: PropsForm) {
  const base = useId()
  return (
    <div className="flex flex-col gap-3">
      <CampoPainel rotulo="Responsável" htmlFor={`${base}-membro`}>
        <SeletorMembro
          id={`${base}-membro`}
          valor={str(config.usuarioId)}
          aoMudar={(usuarioId) => aoMudar({ ...config, usuarioId: usuarioId ?? undefined })}
        />
      </CampoPainel>
      <OpcaoMarcar
        id={`${base}-so-sem`}
        marcado={config.soSemResponsavel === true}
        aoMudar={(v) => aoMudar({ ...config, soSemResponsavel: v })}
        rotulo="Só se a conversa não tiver responsável"
      />
    </div>
  )
}

function FormRodizio({ config, aoMudar }: PropsForm) {
  const base = useId()
  const { data: membros = [] } = useMembros()
  const ids = Array.isArray(config.usuarioIds) ? (config.usuarioIds as string[]) : []
  const removidos = ids.filter((id) => !membros.some((m) => m.usuario_id === id))
  function alternar(id: string, v: boolean) {
    const novo = v ? [...ids, id] : ids.filter((x) => x !== id)
    aoMudar({ ...config, usuarioIds: novo })
  }
  return (
    <div className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 flex w-full items-center justify-between text-[13px] font-medium leading-5">
          Pessoas no rodízio
          <span className="text-xs font-normal tabular-nums text-texto-3">
            {ids.length} {ids.length === 1 ? 'escolhida' : 'escolhidas'}
          </span>
        </legend>
        <div className="max-h-60 overflow-y-auto rounded-ui border border-borda px-3 py-1">
          {membros.map((m) => (
            <OpcaoMarcar
              key={m.usuario_id}
              id={`${base}-${m.usuario_id}`}
              marcado={ids.includes(m.usuario_id)}
              desabilitado={!ids.includes(m.usuario_id) && ids.length >= MAX_RODIZIO}
              aoMudar={(v) => alternar(m.usuario_id, v)}
              rotulo={m.nome}
            />
          ))}
        </div>
        {ids.length === 0 ? <p className="text-xs text-perigo-texto">Escolha ao menos 1 pessoa</p> : null}
        {removidos.length > 0 ? (
          <div className="flex items-center justify-between gap-2 rounded-ui bg-perigo-suave px-3 py-2 text-xs text-perigo-texto">
            <span>
              {removidos.length} {removidos.length === 1 ? 'pessoa removida da conta' : 'pessoas removidas da conta'}
            </span>
            <Button
              variant="fantasma"
              tamanho="sm"
              className="text-perigo-texto"
              onClick={() => aoMudar({ ...config, usuarioIds: ids.filter((id) => !removidos.includes(id)) })}
            >
              Tirar da lista
            </Button>
          </div>
        ) : null}
        <p className="text-xs text-texto-3">Distribui uma conversa para cada pessoa, na ordem em que foram marcadas.</p>
      </fieldset>
      <OpcaoMarcar
        id={`${base}-so-sem`}
        marcado={config.soSemResponsavel !== false}
        aoMudar={(v) => aoMudar({ ...config, soSemResponsavel: v })}
        rotulo="Só se a conversa não tiver responsável"
      />
    </div>
  )
}

function FormEspera({ config, aoMudar, tipo }: PropsForm & { tipo: 'esperar_tempo' | 'esperar_resposta' | 'menu' }) {
  const base = useId()
  const [texto, setTexto] = useState(String(config.quantidade ?? ''))
  const [ultimo, setUltimo] = useState(config.quantidade)
  // Desfazer mudou a config por fora: o campo acompanha.
  if (config.quantidade !== ultimo) {
    setUltimo(config.quantidade)
    if (Number(texto) !== config.quantidade) setTexto(String(config.quantidade ?? ''))
  }
  const erro = erroEspera(config)
  return (
    <div className="flex flex-col gap-3">
      <CampoPainel
        rotulo={tipo === 'esperar_tempo' ? 'Esperar por' : tipo === 'menu' ? 'Tempo para responder' : 'Esperar a resposta por até'}
        htmlFor={`${base}-qtd`}
        erro={erro}
        dica="De 1 minuto a 30 dias."
      >
        <div className="flex gap-2">
          <Input
            id={`${base}-qtd`}
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={texto}
            aria-invalid={Boolean(erro) || undefined}
            aria-describedby={erro ? `${base}-qtd-erro` : undefined}
            onChange={(e) => {
              setTexto(e.target.value)
              const n = Number.parseInt(e.target.value, 10)
              aoMudar({ ...config, quantidade: Number.isFinite(n) ? n : 0 })
            }}
            className="w-24 tabular-nums"
          />
          <Select value={String(config.unidade ?? 'minutos')} onValueChange={(unidade) => aoMudar({ ...config, unidade })}>
            <SelectTrigger aria-label="Unidade" className="flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="minutos">minutos</SelectItem>
              <SelectItem value="horas">horas</SelectItem>
              <SelectItem value="dias">dias</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CampoPainel>
      {tipo === 'esperar_resposta' ? (
        <p className="text-xs text-texto-2">
          Se o lead responder antes, segue por <strong className="font-medium text-texto">Respondeu</strong>; se o tempo acabar, por{' '}
          <strong className="font-medium text-texto">Não respondeu</strong>.
        </p>
      ) : null}
    </div>
  )
}

function FormCondicao({ config, aoMudar }: PropsForm) {
  const base = useId()
  const teste = str(config.teste)
  return (
    <div className="flex flex-col gap-3">
      <CampoPainel rotulo="Teste" htmlFor={`${base}-teste`}>
        <Select value={teste ?? ''} onValueChange={(v) => aoMudar({ teste: v })}>
          <SelectTrigger id={`${base}-teste`}>
            <SelectValue placeholder="Escolha o teste" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(ROTULO_TESTE).map(([valor, rotulo]) => (
              <SelectItem key={valor} value={valor}>
                {rotulo}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CampoPainel>
      {teste === 'tem_tag' ? (
        <CampoPainel rotulo="Tag" htmlFor={`${base}-tag`}>
          <SeletorTag id={`${base}-tag`} valor={str(config.tagId)} aoMudar={(tagId) => aoMudar({ teste, tagId: tagId ?? undefined })} />
        </CampoPainel>
      ) : null}
      {teste === 'esta_na_etapa' ? (
        <CampoPainel rotulo="Etapa" htmlFor={`${base}-etapa`}>
          <SeletorEtapa id={`${base}-etapa`} valor={str(config.etapaId)} aoMudar={(etapaId) => aoMudar({ teste, etapaId })} />
        </CampoPainel>
      ) : null}
      <p className="text-xs text-texto-2">
        Segue por <strong className="font-medium text-sucesso-texto">Sim</strong> ou{' '}
        <strong className="font-medium text-texto">Não</strong>.
      </p>
    </div>
  )
}

/** Id novo de opção do menu (`o1`, `o2`...), sem repetir os que existem. */
function novoIdOpcao(usados: readonly { id: string }[]): string {
  for (let i = usados.length + 1; ; i++) if (!usados.some((o) => o.id === `o${i}`)) return `o${i}`
}

function FormMenu({ config, aoMudar }: PropsForm) {
  const base = useId()
  const texto = typeof config.texto === 'string' ? config.texto : ''
  const opcoes = opcoesDoMenu(config)
  const [tocado, setTocado] = useState(false)
  const erroTexto = !texto.trim() && tocado ? 'Escreva o texto do menu' : texto.length > MAX_TEXTO ? 'Texto longo demais' : null
  const repetidas = new Set(
    opcoes
      .map((o) => normalizarComparacao(o.texto))
      .filter((t, i, l) => t && l.indexOf(t) !== i),
  )
  const mudarOpcoes = (novas: typeof opcoes) => aoMudar({ ...config, opcoes: novas })

  return (
    <div className="flex flex-col gap-4">
      <CampoPainel rotulo="Mensagem" htmlFor={`${base}-texto`} erro={erroTexto} dica="As opções vão numeradas embaixo do texto.">
        <Textarea
          id={`${base}-texto`}
          rows={4}
          value={texto}
          placeholder="Olá, {{primeiro_nome}}! Como podemos ajudar?"
          aria-invalid={Boolean(erroTexto) || undefined}
          aria-describedby={erroTexto ? `${base}-texto-erro` : undefined}
          onChange={(e) => aoMudar({ ...config, texto: e.target.value })}
          onBlur={() => setTocado(true)}
          className="resize-y text-[13px] leading-5"
        />
      </CampoPainel>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 flex w-full items-center justify-between text-[13px] font-medium leading-5">
          Opções
          <span className="text-xs font-normal tabular-nums text-texto-3">
            {opcoes.length}/{MAX_OPCOES_MENU}
          </span>
        </legend>
        <ol className="flex flex-col gap-1.5">
          {opcoes.map((o, i) => {
            const vazia = !o.texto.trim()
            const repetida = repetidas.has(normalizarComparacao(o.texto))
            return (
              <li key={o.id} className="flex items-center gap-2">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-hover text-xs font-semibold tabular-nums text-texto-2">
                  {i + 1}
                </span>
                <Input
                  aria-label={`Opção ${i + 1}`}
                  maxLength={MAX_TEXTO_OPCAO}
                  value={o.texto}
                  placeholder="Ex.: Quero comprar"
                  aria-invalid={(tocado && vazia) || repetida || undefined}
                  className={cn('h-8 flex-1 text-[13px]', ((tocado && vazia) || repetida) && 'border-perigo-traco')}
                  onChange={(e) => mudarOpcoes(opcoes.map((x) => (x.id === o.id ? { ...x, texto: e.target.value } : x)))}
                  onBlur={() => setTocado(true)}
                />
                <Button
                  variant="fantasma"
                  tamanho="icone-sm"
                  aria-label={`Remover opção ${i + 1}`}
                  title="Remover opção (a ligação dela sai junto)"
                  disabled={opcoes.length <= 1}
                  onClick={() => mudarOpcoes(opcoes.filter((x) => x.id !== o.id))}
                >
                  <X />
                </Button>
              </li>
            )
          })}
        </ol>
        {repetidas.size > 0 ? <p className="text-xs text-perigo-texto">Há opções repetidas</p> : null}
        <Button
          variant="secundaria"
          tamanho="sm"
          className="self-start"
          disabled={opcoes.length >= MAX_OPCOES_MENU}
          onClick={() => mudarOpcoes([...opcoes, { id: novoIdOpcao(opcoes), texto: '' }])}
        >
          <Plus /> Adicionar opção
        </Button>
      </fieldset>

      <FormEspera config={{ quantidade: 1, unidade: 'dias', ...config }} aoMudar={aoMudar} tipo="menu" />

      <p className="text-xs text-texto-2">
        Aceita o número ou o texto da opção. Se a resposta não bater, manda uma vez “Não entendi, responda com o número da
        opção.”; se errar de novo ou o tempo acabar, segue por{' '}
        <strong className="font-medium text-texto">Não entendeu / não respondeu</strong>.
      </p>

      <CampoPainel
        rotulo="Texto sem nome"
        htmlFor={`${base}-sem-nome`}
        dica="Usado no lugar de {{nome}} e {{primeiro_nome}} quando o lead não tem nome."
      >
        <Input
          id={`${base}-sem-nome`}
          maxLength={MAX_TEXTO_SEM_NOME}
          placeholder="Ex.: cliente"
          value={str(config.textoSemNome) ?? ''}
          onChange={(e) => aoMudar({ ...config, textoSemNome: e.target.value })}
        />
      </CampoPainel>

      <div className="flex items-start justify-between gap-3 rounded-ui border border-borda px-3 py-2.5">
        <label htmlFor={`${base}-horario`} className="min-w-0 text-[13px] leading-5">
          Só enviar em horário comercial
          <span className="block text-xs leading-4 text-texto-3">Fora do horário, espera abrir.</span>
        </label>
        <Switch
          id={`${base}-horario`}
          checked={config.soHorarioComercial !== false}
          onCheckedChange={(v) => aoMudar({ ...config, soHorarioComercial: v })}
          className="mt-0.5"
        />
      </div>
    </div>
  )
}

function FormHorario() {
  return (
    <p className="text-[13px] text-texto-2">
      Segue na hora se o horário comercial estiver aberto; senão, espera abrir.{' '}
      <Link to="/configuracoes/horario" className="font-medium text-primaria-texto hover:underline">
        Ver horário comercial
      </Link>
    </p>
  )
}

function FormFinalizar() {
  return (
    <p className="text-[13px] text-texto-2">
      Finaliza o atendimento aberto ou em espera da conversa e tira o responsável. Se a conversa já estiver finalizada
      ou arquivada, o passo é pulado.
    </p>
  )
}

export function FormularioNo({ tipo, config, aoMudar }: PropsForm & { tipo: TipoNo }) {
  switch (tipo) {
    case 'gatilho':
      return <FormGatilho config={config} aoMudar={aoMudar} />
    case 'enviar_mensagem':
      return <FormEnviarMensagem config={config} aoMudar={aoMudar} />
    case 'mover_etapa':
      return <FormEtapa config={config} aoMudar={aoMudar} />
    case 'rodizio':
      return <FormRodizio config={config} aoMudar={aoMudar} />
    case 'definir_responsavel':
      return <FormResponsavel config={config} aoMudar={aoMudar} />
    case 'aplicar_tag':
    case 'remover_tag':
      return <FormTag config={config} aoMudar={aoMudar} />
    case 'esperar_tempo':
    case 'esperar_resposta':
      return <FormEspera config={config} aoMudar={aoMudar} tipo={tipo} />
    case 'esperar_horario_comercial':
      return <FormHorario />
    case 'finalizar_atendimento':
      return <FormFinalizar />
    case 'condicao':
      return <FormCondicao config={config} aoMudar={aoMudar} />
    case 'menu':
      return <FormMenu config={config} aoMudar={aoMudar} />
  }
}
