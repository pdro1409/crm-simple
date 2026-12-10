import { BarChart3, Camera, EyeOff, FileText, MapPin, Mic, Phone, Sticker, UserRound, Video, type LucideIcon } from 'lucide-react'
import type { MensagemTipo } from '@/lib/tipos'
import { cn } from '@/lib/utils'

const ICONES: Partial<Record<MensagemTipo, { icone: LucideIcon; rotulo: string }>> = {
  imagem: { icone: Camera, rotulo: 'Foto' },
  audio: { icone: Mic, rotulo: 'Áudio' },
  video: { icone: Video, rotulo: 'Vídeo' },
  documento: { icone: FileText, rotulo: 'Documento' },
  figurinha: { icone: Sticker, rotulo: 'Figurinha' },
  localizacao: { icone: MapPin, rotulo: 'Localização' },
  contato: { icone: UserRound, rotulo: 'Contato' },
  enquete: { icone: BarChart3, rotulo: 'Enquete' },
  visualizacao_unica: { icone: EyeOff, rotulo: 'Visualização única' },
  chamada: { icone: Phone, rotulo: 'Chamada' },
}

/** Ícone do tipo da última mensagem na lista de conversas (texto não tem ícone). */
export function IconeTipoMensagem({ tipo, className }: { tipo: MensagemTipo | null | undefined; className?: string }) {
  const item = tipo ? ICONES[tipo] : undefined
  if (!item) return null
  const Icone = item.icone
  return (
    <Icone className={cn('size-3.5 shrink-0', className)} aria-label={item.rotulo} role="img" data-tipo={tipo} />
  )
}
