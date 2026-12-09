import { AvatarMembro } from '@/components/avatar-membro'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useEuObrigatorio, usePode } from '../auth/sessao'
import { useMapaMembros, useMembros } from '../config/hooks'
import { BlocoRecolhivel } from '../mensagens/BlocoRecolhivel'
import { useDefinirAtendentePrincipal } from './hooks'

/** Valor do Select para "sem atendente principal" (o Radix não aceita string vazia). */
export const SEM_PRINCIPAL = '__sem__'

/**
 * Atendente principal do lead (`leads.responsavel_id`). Começa com quem assumiu a primeira conversa e depois só
 * muda aqui, com `leads.editar`. Sem a permissão, só leitura. Membros com foto; "Sem atendente principal" no fim.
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
    <BlocoRecolhivel titulo="Atendente principal">
      {podeEditar ? (
        <Select
          value={responsavelId ?? SEM_PRINCIPAL}
          disabled={definir.isPending}
          onValueChange={(v) => definir.mutate({ leadId, usuarioId: v === SEM_PRINCIPAL ? null : v })}
        >
          <SelectTrigger aria-label="Atendente principal do lead">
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
        <span className="flex min-w-0 items-center gap-2">
          <AvatarMembro membro={atual} className="size-7 text-[11px]" />
          <span className={atual ? 'truncate text-sm font-medium' : 'truncate text-sm text-texto-3'}>
            {atual ? nomeDe(atual) : 'Sem atendente principal'}
          </span>
        </span>
      )}
      <p className="mt-1.5 text-xs text-texto-3">Fixo do lead. A conversa pode estar com outra pessoa.</p>
    </BlocoRecolhivel>
  )
}
