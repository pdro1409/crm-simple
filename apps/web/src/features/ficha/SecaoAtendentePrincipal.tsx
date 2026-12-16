import { AvatarMembro } from '@/components/avatar-membro'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useEuObrigatorio, usePode } from '../auth/sessao'
import { useMapaMembros, useMembros } from '../config/hooks'
import { useDefinirAtendentePrincipal } from './hooks'
import { LinhaFicha } from './partes'

/** Valor do Select para "sem atendente principal" (o Radix não aceita string vazia). */
export const SEM_PRINCIPAL = '__sem__'

/** Seletor sem borda, com cara de valor da linha (borda só no foco). */
export const CLASSE_SELETOR_LINHA =
  'h-8 w-auto max-w-full gap-1 border-transparent bg-transparent px-1.5 text-[13px] shadow-none hover:border-transparent hover:bg-hover'

/**
 * Atendente principal do lead (`leads.responsavel_id`). Começa com quem assumiu a primeira conversa e depois só
 * muda aqui, com `leads.editar`. Sem a permissão, só leitura. Membros com foto; "Sem atendente principal" no fim.
 * Linha "Atendente principal" da seção Atendimento.
 */
export function SecaoAtendentePrincipal({ leadId, responsavelId }: { leadId: string; responsavelId: string | null }) {
  const eu = useEuObrigatorio()
  const podeEditar = usePode('leads.editar')
  const { data: membros = [] } = useMembros()
  const mapa = useMapaMembros()
  const definir = useDefinirAtendentePrincipal()
  const atual = responsavelId ? mapa.get(responsavelId) : null
  const nomeDe = (m: { usuario_id: string; nome: string }) => (m.usuario_id === eu.usuarioId ? `${m.nome} (você)` : m.nome)

  return (
    <LinhaFicha rotulo="Atendente principal">
      {podeEditar ? (
        <Select
          value={responsavelId ?? SEM_PRINCIPAL}
          disabled={definir.isPending}
          onValueChange={(v) => definir.mutate({ leadId, usuarioId: v === SEM_PRINCIPAL ? null : v })}
        >
          <SelectTrigger
            aria-label="Atendente principal do lead"
            title="Fixo do lead. A conversa pode estar com outra pessoa."
            className={CLASSE_SELETOR_LINHA}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {membros.map((m) => (
              <SelectItem key={m.usuario_id} value={m.usuario_id}>
                <span className="flex min-w-0 items-center gap-2">
                  <AvatarMembro membro={m} className="size-6 text-[10px]" />
                  <span className="truncate">{nomeDe(m)}</span>
                </span>
              </SelectItem>
            ))}
            {membros.length > 0 ? <SelectSeparator /> : null}
            <SelectItem value={SEM_PRINCIPAL}>
              <span className="flex min-w-0 items-center gap-2 text-texto-2">
                <AvatarMembro membro={null} className="size-6 text-[10px]" />
                <span className="truncate">Sem atendente principal</span>
              </span>
            </SelectItem>
          </SelectContent>
        </Select>
      ) : (
        <span className="flex min-w-0 items-center gap-2" title="Fixo do lead. A conversa pode estar com outra pessoa.">
          <AvatarMembro membro={atual} className="size-6 text-[10px]" />
          <span className={atual ? 'truncate text-[13px] font-medium' : 'truncate text-[13px] text-texto-3'}>
            {atual ? nomeDe(atual) : 'Sem atendente principal'}
          </span>
        </span>
      )}
    </LinhaFicha>
  )
}
