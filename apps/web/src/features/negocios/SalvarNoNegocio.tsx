import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { mensagemDeErro } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import { tituloDoNegocio } from './formato'
import { ListaEscolha } from './ListaEscolha'
import { useSalvarDaMensagem, type NegocioResumo } from './hooks'
import { NovoNegocioDialog, type LeadEscolhido } from './NovoNegocioDialog'

const CAMPOS = 'id, lead_id, funil_id, etapa_id, titulo, valor, fechado_em, criado_em'

/** Negócios abertos (etapa normal: sem `fechado_em`) do lead, do mais recente ao mais antigo. */
async function buscarAbertos(leadId: string): Promise<NegocioResumo[]> {
  const { data, error } = await supabase
    .from('negocios')
    .select(CAMPOS)
    .eq('lead_id', leadId)
    .is('fechado_em', null)
    .order('criado_em', { ascending: false })
  if (error) throw error
  return data
}

type Escolha = { mensagemId: string; abertos: NegocioResumo[] }

/**
 * "Salvar no negócio" na mensagem com mídia (documento ou imagem). Um negócio aberto: salva direto (toast).
 * Vários: pergunta qual. Nenhum: oferece criar um (e salva nele). Erros da API em toast.
 * Devolve `iniciar(mensagemId)` e o elemento dos diálogos (renderizar uma vez).
 */
export function useSalvarNoNegocio(lead: LeadEscolhido): { iniciar: (mensagemId: string) => void; dialogos: ReactNode } {
  const qc = useQueryClient()
  const salvar = useSalvarDaMensagem()
  const [escolha, setEscolha] = useState<Escolha | null>(null)
  const [criandoPara, setCriandoPara] = useState<string | null>(null)

  function salvarEm(negocio: Pick<NegocioResumo, 'id' | 'titulo'>, mensagemId: string) {
    salvar.mutate(
      { negocioId: negocio.id, mensagemId },
      {
        onSuccess: () => {
          setEscolha(null)
          toast.success('Salvo no negócio', { description: tituloDoNegocio(negocio.titulo, lead) })
        },
        onError: (e) => toast.error(mensagemDeErro(e)),
      },
    )
  }

  function iniciar(mensagemId: string) {
    void qc
      .fetchQuery({ queryKey: ['negocios-abertos', lead.id], queryFn: () => buscarAbertos(lead.id), staleTime: 0 })
      .then((abertos) => {
        if (abertos.length === 1) salvarEm(abertos[0]!, mensagemId)
        else setEscolha({ mensagemId, abertos })
      })
      .catch(() => toast.error('Não foi possível carregar os negócios.'))
  }

  const dialogos = (
    <>
      <Dialog open={Boolean(escolha)} onOpenChange={(v) => !v && !salvar.isPending && setEscolha(null)}>
        {escolha ? (
          <DialogContent titulo="Salvar no negócio" largura="sm">
            <ListaEscolha
              lead={lead}
              abertos={escolha.abertos}
              salvando={salvar.isPending ? salvar.variables?.negocioId : undefined}
              aoEscolher={(n) => salvarEm(n, escolha.mensagemId)}
              aoCriar={() => {
                setCriandoPara(escolha.mensagemId)
                setEscolha(null)
              }}
            />
          </DialogContent>
        ) : null}
      </Dialog>
      <NovoNegocioDialog
        aberto={Boolean(criandoPara)}
        aoMudar={(v) => !v && setCriandoPara(null)}
        lead={lead}
        aoCriado={(n) => {
          if (criandoPara) salvarEm(n, criandoPara)
          setCriandoPara(null)
        }}
      />
    </>
  )

  return { iniciar, dialogos }
}
