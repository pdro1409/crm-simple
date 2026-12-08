import { Badge } from '@/components/ui/badge'
import type { ConexaoStatus } from '@/lib/tipos'

const ROTULO: Record<ConexaoStatus, string> = {
  conectado: 'Conectado',
  aguardando_qr: 'Aguardando QR',
  desconectado: 'Desconectado',
}

const TOM = { conectado: 'sucesso', aguardando_qr: 'aviso', desconectado: 'perigo' } as const

const PONTO: Record<ConexaoStatus, string> = {
  conectado: 'bg-primaria',
  aguardando_qr: 'bg-amber-500',
  desconectado: 'bg-perigo',
}

export function SeloStatus({ status }: { status: ConexaoStatus }) {
  return (
    <Badge tom={TOM[status]}>
      <span aria-hidden className={`size-1.5 rounded-full ${PONTO[status]}`} />
      {ROTULO[status]}
    </Badge>
  )
}
