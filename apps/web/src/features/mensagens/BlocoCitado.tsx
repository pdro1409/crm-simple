import { useQuery } from '@tanstack/react-query'
import { Reply, X } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import type { Mensagem } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { corEscura } from '../funil/cores-etapa'
import {
  autorCitacao,
  corCitacao,
  resumoMensagem,
  useContextoCitacao,
  type ContextoCitacao,
  type MensagemCitavel,
  type Respondendo,
} from './citacao'

/** Componentes da resposta com citação: bloco citado na bolha, faixa da caixa de envio e botão. */

function Citado({ nome, trecho, cor }: { nome: string | null; trecho: string; cor: string }) {
  return (
    <>
      {nome ? (
        <span className="block truncate text-[12.5px] font-semibold leading-4" style={{ color: corEscura(cor) }}>
          {nome}
        </span>
      ) : null}
      <span className="line-clamp-2 break-words text-[13px] leading-[17px] text-texto-2">{trecho}</span>
    </>
  )
}

const classeBloco = 'block w-full min-w-0 rounded-[6px] border-l-4 bg-texto/5 px-2 py-1 text-left'

/** Original fora das páginas carregadas: busca só o necessário para o nome e o trecho. */
function useMensagemCitada(id: string) {
  return useQuery({
    queryKey: ['mensagem-citada', id],
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('mensagens')
        .select('id, direcao, tipo, texto, midia_nome, enviado_por, assinatura, externo_id')
        .eq('id', id)
        .maybeSingle()
      if (error) throw error
      return data
    },
  })
}

/** Bloco citado no topo da bolha. Com a original no CRM, clicar leva até ela. */
export function BlocoCitado({ m }: { m: Pick<Mensagem, 'responde_a_id' | 'citacao_externo_id' | 'citacao_previa'> }) {
  const ctx = useContextoCitacao()
  const id = m.responde_a_id
  if (id && ctx) {
    const carregada = ctx.porId.get(id)
    if (carregada) return <CitadoComLink id={id} original={carregada} previa={m.citacao_previa} ctx={ctx} />
    return <CitadoBuscado id={id} previa={m.citacao_previa} ctx={ctx} />
  }
  if (!id && !m.citacao_externo_id) return null
  // Original anterior ao CRM (ou apagada): só o trecho que veio do WhatsApp, sem link.
  const trecho = m.citacao_previa ?? 'Mensagem anterior'
  return (
    <div className={cn(classeBloco, 'mb-1 border-l-borda-forte')} data-testid="bloco-citado" aria-label={`Mensagem citada: ${trecho}`}>
      <Citado nome={null} trecho={trecho} cor="var(--color-texto-3)" />
    </div>
  )
}

function CitadoBuscado({ id, previa, ctx }: { id: string; previa: string | null; ctx: ContextoCitacao }) {
  const { data } = useMensagemCitada(id)
  return <CitadoComLink id={id} original={data ?? null} previa={previa} ctx={ctx} />
}

function CitadoComLink({
  id,
  original,
  previa,
  ctx,
}: {
  id: string
  original: MensagemCitavel | null
  previa: string | null
  ctx: ContextoCitacao
}) {
  const autor = original ? autorCitacao(original, ctx) : null
  const cor = corCitacao(autor?.voce ?? false, ctx.leadId)
  const trecho = original ? resumoMensagem(original) : (previa ?? 'Mensagem')
  return (
    <button
      type="button"
      onClick={() => ctx.irPara(id)}
      className={cn(classeBloco, 'mb-1 hover:bg-texto/10 focus-visible:outline-2 focus-visible:outline-foco')}
      style={{ borderLeftColor: cor }}
      aria-label={`Ir para a mensagem citada${autor ? ` de ${autor.nome}` : ''}: ${trecho}`}
      data-testid="bloco-citado"
    >
      <Citado nome={autor?.nome ?? null} trecho={trecho} cor={cor} />
    </button>
  )
}

/** Faixa "respondendo a" acima do campo da caixa de envio. */
export function FaixaResposta({ respondendo, aoCancelar }: { respondendo: Respondendo; aoCancelar: () => void }) {
  return (
    <div className="flex items-center gap-2 px-3 pt-2.5" role="group" aria-label="Respondendo a">
      <div className={cn(classeBloco, 'flex-1 bg-superficie shadow-ui')} style={{ borderLeftColor: respondendo.cor }}>
        <Citado nome={respondendo.nome} trecho={respondendo.trecho} cor={respondendo.cor} />
      </div>
      <button
        type="button"
        aria-label="Cancelar resposta"
        onClick={aoCancelar}
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-texto-2 hover:bg-hover hover:text-texto focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:size-11"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  )
}

/** Botão "Responder" ao lado do de reagir (hover e foco; no toque fica sempre visível). */
export function BotaoResponder({
  saida,
  desabilitado,
  aoResponder,
}: {
  saida: boolean
  desabilitado?: boolean
  aoResponder: () => void
}) {
  return (
    <button
      type="button"
      disabled={desabilitado}
      onClick={aoResponder}
      aria-label={desabilitado ? 'Responder (aguardando confirmação do WhatsApp)' : 'Responder'}
      title={desabilitado ? 'Aguardando confirmação do WhatsApp' : 'Responder'}
      className={cn(
        'absolute top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full border border-borda bg-superficie text-texto-3 opacity-0 shadow-bolha hover:text-texto focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-foco group-hover:opacity-100 disabled:cursor-not-allowed disabled:group-hover:opacity-50 max-md:hidden pointer-coarse:hidden',
        saida ? 'right-full mr-11' : 'left-full ml-11',
      )}
    >
      <Reply className="size-4" aria-hidden />
    </button>
  )
}

