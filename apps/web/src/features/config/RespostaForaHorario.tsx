import { useRef, useState, type FormEvent } from 'react'
import { Lock, Plus, TriangleAlert } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { EstadoErro } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { AvisoErro, Label, Textarea } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Interruptor } from '@/components/ui/switch'
import { ApiError, api, mensagemDeErro } from '@/lib/api'
import { horaCurta } from '@/lib/formato'
import { supabase } from '@/lib/supabase'
import { pode } from '@/lib/permissoes'
import { cn } from '@/lib/utils'
import { useEuObrigatorio } from '../auth/sessao'
import { TEXTO_FORA_HORARIO } from '../mensagens/autoria'
import {
  deLinha,
  inserirVariavel,
  MAX_MENSAGEM,
  previaResposta,
  validarMensagem,
  VARIAVEIS,
  type RespostaForaHorario as Resposta,
} from './fora-horario'
import { Cartao } from './partes'

const CHAVE = ['resposta-fora-horario']

function useRespostaForaHorario() {
  return useQuery({
    queryKey: CHAVE,
    queryFn: async (): Promise<Resposta> => {
      const { data, error } = await supabase
        .from('respostas_fora_horario')
        .select('ativo, mensagem, atualizado_em')
        .maybeSingle()
      if (error) throw error
      return deLinha(data)
    },
  })
}

function useSalvarResposta() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (corpo: { ativo: boolean; mensagem: string }) => api.put<Resposta>('/api/resposta-fora-horario', corpo),
    onSuccess: (resp) => qc.setQueryData(CHAVE, resp),
  })
}

/**
 * Configurações › Horário comercial › "Responder fora do horário". Edita quem tem `automacoes.editar` (a mesma do
 * horário); sem ela, só leitura. `temFaixas`: o horário salvo tem ao menos uma faixa (sem faixas, nunca responde).
 */
export function RespostaForaHorario({ temFaixas }: { temFaixas: boolean }) {
  const resposta = useRespostaForaHorario()
  const podeEditar = pode(useEuObrigatorio(), 'automacoes.editar')

  if (resposta.isPending) {
    return (
      <Cartao>
        <div className="flex flex-col gap-3 p-4" aria-busy="true" aria-label="Carregando resposta fora do horário">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-16 w-3/4" />
        </div>
      </Cartao>
    )
  }
  if (resposta.isError) {
    return (
      <Cartao>
        <EstadoErro texto="Não foi possível carregar a resposta fora do horário." aoTentar={() => void resposta.refetch()} />
      </Cartao>
    )
  }
  return <Formulario inicial={resposta.data} temFaixas={temFaixas} podeEditar={podeEditar} />
}

function Formulario({ inicial, temFaixas, podeEditar }: { inicial: Resposta; temFaixas: boolean; podeEditar: boolean }) {
  const [base, setBase] = useState(inicial)
  const [ativo, setAtivo] = useState(inicial.ativo)
  const [mensagem, setMensagem] = useState(inicial.mensagem)
  const [tocado, setTocado] = useState(false)
  const [salvoEm, setSalvoEm] = useState<Date | null>(null)
  const [semPermissao, setSemPermissao] = useState(!podeEditar)
  const campo = useRef<HTMLTextAreaElement>(null)
  const salvar = useSalvarResposta()

  const erro = validarMensagem(mensagem)
  const alterado = ativo !== base.ativo || mensagem.trim() !== base.mensagem
  const leitura = semPermissao

  function mudou() {
    setSalvoEm(null)
    salvar.reset()
  }

  function inserir(variavel: string) {
    const el = campo.current
    const inicio = el?.selectionStart ?? mensagem.length
    const fim = el?.selectionEnd ?? mensagem.length
    const r = inserirVariavel(mensagem, inicio, fim, variavel)
    if (!r) return
    setMensagem(r.texto)
    mudou()
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(r.cursor, r.cursor)
    })
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    setTocado(true)
    if (erro || !alterado || leitura) return
    salvar.mutate(
      { ativo, mensagem: mensagem.trim() },
      {
        onSuccess: (resp) => {
          setBase(resp)
          setAtivo(resp.ativo)
          setMensagem(resp.mensagem)
          setTocado(false)
          setSalvoEm(new Date())
          toast.success('Resposta salva')
        },
        onError: (e) => {
          if (e instanceof ApiError && e.status === 403) setSemPermissao(true)
        },
      },
    )
  }

  const mostrarErro = (tocado || mensagem.length > 0) && erro
  const previa = previaResposta(mensagem.trim() || ' ')

  return (
    <Cartao>
      <form className="flex flex-col" aria-label="Resposta fora do horário" onSubmit={enviar} noValidate>
        <div className="flex flex-col gap-4 p-4">
          <div className="flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <p id="rotulo-fora-horario" className="text-sm font-semibold">
                Responder fora do horário
              </p>
              <p className="text-[13px] text-texto-2">
                Quando um lead escreve com a empresa fechada. Uma vez por conversa até abrir; não envia se alguém já
                respondeu.
              </p>
            </div>
            <Interruptor
              ligado={ativo}
              disabled={leitura || salvar.isPending}
              aoMudar={(v) => {
                setAtivo(v)
                mudou()
              }}
              aria-labelledby="rotulo-fora-horario"
            />
          </div>

          {!temFaixas ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-ui border border-aviso-borda bg-aviso-suave px-3 py-2.5 text-[13px] text-aviso-texto"
            >
              <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden />
              Cadastre ao menos um horário para a resposta funcionar
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="mensagem-fora-horario">Mensagem</Label>
              <span className="text-xs tabular-nums text-texto-3" aria-live="polite">
                {mensagem.length}/{MAX_MENSAGEM}
              </span>
            </div>
            <Textarea
              ref={campo}
              id="mensagem-fora-horario"
              rows={4}
              value={mensagem}
              readOnly={leitura}
              maxLength={MAX_MENSAGEM}
              aria-invalid={Boolean(mostrarErro) || undefined}
              aria-describedby={mostrarErro ? 'mensagem-fora-horario-erro' : 'mensagem-fora-horario-dica'}
              className="resize-y leading-5 read-only:bg-superficie-2"
              onChange={(e) => {
                setMensagem(e.target.value)
                mudou()
              }}
              onBlur={() => setTocado(true)}
            />
            {mostrarErro ? (
              <p id="mensagem-fora-horario-erro" role="alert" className="text-xs text-perigo-texto">
                {erro}
              </p>
            ) : (
              <p id="mensagem-fora-horario-dica" className="text-xs text-texto-3">
                {VARIAVEIS.map((v) => `${v.chave}: ${v.dica}`).join('. ')}.
              </p>
            )}
            {!leitura ? (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Inserir variável">
                {VARIAVEIS.map((v) => (
                  <Button
                    key={v.chave}
                    variant="secundaria"
                    tamanho="sm"
                    aria-label={`Inserir ${v.chave} (${v.rotulo.toLowerCase()})`}
                    disabled={mensagem.length + v.chave.length > MAX_MENSAGEM}
                    onClick={() => inserir(v.chave)}
                  >
                    <Plus />
                    <span className="font-mono text-[12px]">{v.chave}</span>
                  </Button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <p className="text-[13px] font-medium">Prévia</p>
            <div className="fundo-chat flex justify-end rounded-ui px-3 py-3">
              <div
                className={cn(
                  'max-w-[85%] rounded-ui bg-bolha-saida px-2 py-1.5 text-[14.2px] leading-[19px] shadow-bolha',
                  !ativo && 'opacity-60',
                )}
                data-testid="previa-fora-horario"
              >
                <p className="mb-0.5 text-[12px] font-medium leading-4 text-bolha-meta">{TEXTO_FORA_HORARIO}</p>
                <p className="whitespace-pre-wrap break-words">{previa}</p>
              </div>
            </div>
            <p className="text-xs text-texto-3">
              Exemplo com a lead Maria, que escreveu à noite e a empresa abre amanhã às 8h.
              {!ativo ? ' Desligada: nada é enviado.' : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-borda bg-superficie-2 px-4 py-3">
          <div className="mr-auto min-w-0 flex-1 basis-56" aria-live="polite">
            {leitura ? (
              <p className="flex items-center gap-1.5 text-[13px] text-texto-2">
                <Lock className="size-3.5 shrink-0" aria-hidden />
                Seu cargo só permite ver esta resposta.
              </p>
            ) : salvar.isError ? (
              <AvisoErro texto={mensagemDeErro(salvar.error)} />
            ) : salvoEm && !alterado ? (
              <p className="text-[13px] text-texto-3">Salvo às {horaCurta(salvoEm)}</p>
            ) : null}
          </div>
          {!leitura ? (
            <Button
              type="submit"
              aria-label="Salvar resposta fora do horário"
              carregando={salvar.isPending}
              disabled={!alterado || Boolean(erro)}
            >
              Salvar
            </Button>
          ) : null}
        </div>
      </form>
    </Cartao>
  )
}
