import { Badge } from '@/components/ui/badge'
import type { ConexaoStatus } from '@/lib/tipos'

const ROTULO_STATUS: Record<ConexaoStatus, string> = {
  conectado: 'Conectado',
  aguardando_qr: 'Aguardando QR',
  desconectado: 'Desconectado',
}

const TOM = { conectado: 'sucesso', aguardando_qr: 'aviso', desconectado: 'perigo' } as const

const PONTO: Record<ConexaoStatus, string> = {
  conectado: 'bg-sucesso',
  aguardando_qr: 'bg-aviso',
  desconectado: 'bg-perigo',
}

export function SeloStatus({ status }: { status: ConexaoStatus }) {
  return (
    <Badge tom={TOM[status]} data-status={status}>
      <span aria-hidden className={`size-1.5 rounded-full ${PONTO[status]}`} />
      {ROTULO_STATUS[status]}
    </Badge>
  )
}

/** Só a bolinha da cor do status (para listas e seletores). */
export function PontoStatus({ status }: { status: ConexaoStatus }) {
  return <span aria-hidden data-status={status} className={`size-2 shrink-0 rounded-full ${PONTO[status]}`} />
}
