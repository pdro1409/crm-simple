import { useId, useState } from 'react'
import { Loader2, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { CARACTERES_PULSO, MODOS_MELHORAR, MSG_IA_NAO_CONFIGURADA, USOS_SELO_NOVO, type IaCaixa, type ModoMelhorar } from './ia'

/**
 * Botão ✨ da caixa de envio: abre o menu dos 4 modos. Chama atenção para o recurso com a dica da primeira vez
 * (balão, guardado por usuário), o selo "Novo" até 3 usos e um anel que pulsa quando o texto passa de 40 caracteres.
 */
export function BotaoMelhorar({
  ia,
  texto,
  desabilitado,
  carregando,
  aoEscolher,
  className,
}: {
  ia: IaCaixa
  texto: string
  desabilitado?: boolean
  carregando: boolean
  aoEscolher: (modo: ModoMelhorar) => void
  className?: string
}) {
  const idMotivo = useId()
  const idDica = useId()
  const vazio = texto.trim().length === 0
  const motivo = !ia.configurada ? MSG_IA_NAO_CONFIGURADA : vazio ? 'Escreva uma mensagem para melhorar' : null
  const bloqueado = Boolean(desabilitado) || !ia.configurada || vazio || carregando

  // Pulso: cada vez que o texto passa de 40 caracteres (de novo), o anel pulsa 3 vezes e para.
  const longo = texto.trim().length > CARACTERES_PULSO
  const [longoVisto, setLongoVisto] = useState(longo)
  const [pulso, setPulso] = useState(0)
  if (longo !== longoVisto) {
    setLongoVisto(longo)
    if (longo && ia.configurada) setPulso((p) => p + 1)
  }
  const [pulsoTerminado, setPulsoTerminado] = useState(0)
  const pulsando = pulso > pulsoTerminado && ia.configurada && !carregando

  const mostrarDica = ia.configurada && !ia.dicaVista && !desabilitado
  const selo = ia.configurada && ia.usosMelhorar < USOS_SELO_NOVO

  return (
    <span className={cn('relative inline-flex shrink-0 self-end', className)} title={motivo ?? undefined}>
      <Menu
        onOpenChange={(aberto) => {
          if (aberto && !ia.dicaVista) ia.aoVerDica()
        }}
      >
        <MenuTrigger asChild>
          <Button
            variant="fantasma"
            tamanho="icone"
            aria-label={carregando ? 'Melhorando texto…' : 'Melhorar texto'}
            aria-describedby={[motivo ? idMotivo : null, mostrarDica ? idDica : null].filter(Boolean).join(' ') || undefined}
            disabled={bloqueado}
            data-pulsando={pulsando || undefined}
            className={cn(
              'relative size-11 rounded-full text-primaria-texto @max-lg:w-9 hover:text-primaria-texto [&_svg]:size-5',
              !ia.configurada && 'text-texto-3',
            )}
          >
            {pulsando ? (
              <span
                key={pulso}
                aria-hidden
                className="pulso-ia pointer-events-none absolute inset-1 rounded-full border-2 border-primaria"
                onAnimationEnd={() => setPulsoTerminado(pulso)}
              />
            ) : null}
            {carregando ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
          </Button>
        </MenuTrigger>
        <MenuContent side="top" align="end" className="w-60">
          <MenuLabel>Melhorar texto com IA</MenuLabel>
          {MODOS_MELHORAR.map((m) => (
            <MenuItem key={m.modo} onSelect={() => aoEscolher(m.modo)} className="flex-col items-start gap-0 py-1.5">
              <span className="text-sm">{m.rotulo}</span>
              <span className="text-xs text-texto-3">{m.descricao}</span>
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
      {selo ? (
        <span
          aria-hidden
          className="pointer-events-none absolute -right-0.5 top-0 rounded-full bg-primaria px-1 text-[9px] font-semibold uppercase leading-[14px] tracking-wide text-sobre-primaria"
        >
          Novo
        </span>
      ) : null}
      {motivo ? (
        <span id={idMotivo} className="sr-only">
          {motivo}
        </span>
      ) : null}
      {mostrarDica ? (
        <div
          id={idDica}
          role="note"
          aria-label="Dica: Melhorar texto"
          className="absolute bottom-full right-0 z-30 mb-2 w-72 rounded-ui bg-dica p-3 text-sobre-dica shadow-flutuante"
        >
          <div className="flex items-start gap-2">
            <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold">Novo: melhorar texto com IA</p>
              <p className="mt-1 text-xs leading-relaxed opacity-90">
                Escreva a mensagem e toque em ✨ para corrigir ou deixar mais clara, formal ou simpática. Você vê a prévia antes
                de trocar.
              </p>
            </div>
            <button
              type="button"
              aria-label="Fechar dica"
              onClick={ia.aoVerDica}
              className="-m-1 inline-flex size-7 shrink-0 items-center justify-center rounded-full opacity-80 hover:bg-white/10 hover:opacity-100 pointer-coarse:size-11"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
          <div className="mt-2 flex justify-end">
            <Button tamanho="sm" variant="secundaria" onClick={ia.aoVerDica}>
              Entendi
            </Button>
          </div>
          <span aria-hidden className="absolute -bottom-1 right-4 size-2 rotate-45 bg-dica" />
        </div>
      ) : null}
    </span>
  )
}
