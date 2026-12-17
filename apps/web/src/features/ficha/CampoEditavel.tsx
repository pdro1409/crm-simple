import { useId, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { Pencil } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import { mensagemDeErro } from '@/lib/api'
import { cn } from '@/lib/utils'

type Estado = 'lendo' | 'editando' | 'salvando'

/**
 * Campo da ficha editado no próprio lugar: um clique vira campo de texto; Enter ou sair do campo salva;
 * Esc cancela. Enquanto salva, mostra "Salvando…". Se der erro, mostra a mensagem e mantém o que foi digitado.
 */
export function CampoEditavel({
  rotulo,
  valor,
  vazio,
  exibir,
  valorInicial,
  aoSalvar,
  validar,
  mascara,
  renderErro,
  tipo = 'text',
  inputMode,
  autoComplete,
  maxLength,
  placeholder,
  icone,
  acessorio,
  somenteLeitura = false,
  alinhar = 'esquerda',
}: {
  /** Nome do campo (rótulo acessível e do botão). */
  rotulo: string
  /** Valor atual (null = vazio). */
  valor: string | null
  /** Texto cinza do campo vazio, ex.: "Adicionar e-mail". */
  vazio: string
  /** Como o valor aparece na ficha (máscara). Padrão: o próprio valor. */
  exibir?: (valor: string) => ReactNode
  /** Texto que o campo de edição começa mostrando. Padrão: o próprio valor. */
  valorInicial?: string
  /** Grava o texto digitado. Erro (lançado) fica no campo. */
  aoSalvar: (texto: string) => Promise<unknown>
  /** Erro de validação local (sem ir ao servidor), ou null. */
  validar?: (texto: string) => string | null
  /** Máscara aplicada enquanto digita. */
  mascara?: (texto: string) => string
  /** Erro com conteúdo próprio (ex.: link para o lead com o mesmo CPF). */
  renderErro?: (erro: unknown) => ReactNode | null
  tipo?: 'text' | 'email' | 'tel'
  inputMode?: HTMLAttributes<HTMLInputElement>['inputMode']
  autoComplete?: string
  maxLength?: number
  placeholder?: string
  icone?: ReactNode
  /** Conteúdo à direita do valor no modo leitura (ex.: botão Revelar). */
  acessorio?: ReactNode
  /** Sem `leads.editar`: só mostra o valor (vazio vira "—"). */
  somenteLeitura?: boolean
  /** `direita`: valor alinhado à direita, para as linhas rótulo/valor do Perfil. */
  alinhar?: 'esquerda' | 'direita'
}) {
  const [estado, setEstadoBase] = useState<Estado>('lendo')
  // O blur pode chegar depois do Enter (ou ao desmontar): o ref evita salvar duas vezes.
  const estadoRef = useRef<Estado>('lendo')
  const setEstado = (e: Estado) => {
    estadoRef.current = e
    setEstadoBase(e)
  }
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState<unknown>(null)
  const [tentado, setTentado] = useState<string | null>(null)
  const cancelado = useRef(false)
  const id = useId()
  const inicial = valorInicial ?? valor ?? ''

  function abrir() {
    cancelado.current = false
    setTexto(inicial)
    setErro(null)
    setTentado(null)
    setEstado('editando')
  }

  function cancelar() {
    cancelado.current = true
    setErro(null)
    setEstado('lendo')
  }

  async function salvar(origem: 'enter' | 'blur') {
    if (cancelado.current || estadoRef.current !== 'editando') return
    if (texto.trim() === inicial.trim()) {
      setErro(null)
      setEstado('lendo')
      return
    }
    // Sair do campo com o mesmo texto que acabou de falhar não tenta de novo.
    if (origem === 'blur' && erro && tentado === texto) return
    const local = validar?.(texto) ?? null
    if (local) {
      setErro(new Error(local))
      setTentado(texto)
      return
    }
    setEstado('salvando')
    setTentado(texto)
    try {
      await aoSalvar(texto)
      setErro(null)
      setEstado('lendo')
    } catch (e) {
      setErro(e)
      setEstado('editando')
    }
  }

  function aoTeclar(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      void salvar('enter')
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancelar()
    }
  }

  const direita = alinhar === 'direita'
  const textoValor = (v: string) => (exibir ? exibir(v) : v)
  const dica = valor && typeof textoValor(valor) === 'string' ? (textoValor(valor) as string) : undefined

  if (somenteLeitura) {
    return (
      <div className={cn('flex min-w-0 items-center gap-1', direita && 'w-full')}>
        <div
          className={cn(
            'flex min-h-8 min-w-0 flex-1 items-center gap-2 text-sm pointer-coarse:min-h-11',
            direita && 'justify-end text-right',
          )}
        >
          {icone ? <span className="shrink-0 text-texto-3 [&_svg]:size-4">{icone}</span> : null}
          {valor ? (
            <span className="min-w-0 flex-1 truncate text-texto" title={dica}>
              {textoValor(valor)}
            </span>
          ) : (
            <span className="min-w-0 flex-1 truncate text-texto-3">—</span>
          )}
        </div>
        {acessorio}
      </div>
    )
  }

  if (estado === 'lendo') {
    return (
      <div className={cn('flex min-w-0 items-center gap-1', direita && 'w-full')}>
        <button
          type="button"
          onClick={abrir}
          aria-label={valor ? `Editar ${rotulo.toLowerCase()}` : vazio}
          title={dica}
          className={cn(
            'group -mx-1.5 flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-ui px-1.5 text-left text-sm hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:min-h-11',
            direita && 'text-right',
          )}
        >
          {icone ? <span className="shrink-0 text-texto-3 [&_svg]:size-4">{icone}</span> : null}
          {valor ? (
            <span className="min-w-0 flex-1 truncate text-texto">{textoValor(valor)}</span>
          ) : (
            <span className="min-w-0 flex-1 truncate text-texto-3">{vazio}</span>
          )}
          <Pencil
            aria-hidden
            className="size-3.5 shrink-0 text-texto-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:hidden"
          />
        </button>
        {acessorio}
      </div>
    )
  }

  const salvando = estado === 'salvando'
  const conteudoErro = erro ? (renderErro?.(erro) ?? mensagemDeErro(erro)) : null
  return (
    <div className="flex w-full min-w-0 flex-col gap-1 text-left">
      <div className="relative">
        <input
          autoFocus
          id={id}
          type={tipo}
          inputMode={inputMode}
          autoComplete={autoComplete ?? 'off'}
          maxLength={maxLength}
          placeholder={placeholder}
          value={texto}
          readOnly={salvando}
          aria-label={rotulo}
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? `${id}-erro` : undefined}
          aria-busy={salvando || undefined}
          onChange={(e) => {
            setTexto(mascara ? mascara(e.target.value) : e.target.value)
          }}
          onBlur={() => void salvar('blur')}
          onKeyDown={aoTeclar}
          className={cn(
            'h-8 w-full min-w-0 rounded-ui border border-primaria-traco bg-superficie px-2 text-sm outline-none ring-3 ring-primaria/15 pointer-coarse:h-11 pointer-coarse:text-base',
            salvando && 'pr-24 text-texto-2',
            Boolean(erro) && 'border-perigo-traco ring-perigo/15',
          )}
        />
        {salvando ? (
          <span role="status" className="absolute inset-y-0 right-2 flex items-center gap-1.5 text-xs text-texto-3">
            <Spinner className="size-3.5" />
            Salvando…
          </span>
        ) : null}
      </div>
      {conteudoErro ? (
        <div id={`${id}-erro`} role="alert" className="text-xs text-perigo-texto">
          {conteudoErro}
        </div>
      ) : null}
    </div>
  )
}
