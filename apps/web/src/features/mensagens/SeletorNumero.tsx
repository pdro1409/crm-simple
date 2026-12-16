import { useRef } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/dropdown-menu'
import { formatarTelefone } from '@/lib/formato'
import { cn } from '@/lib/utils'
import { PontoStatus } from '../conexoes/status'
import type { OpcaoNumero } from './seletor-numero'

const ROTULO_ACAO: Record<Exclude<OpcaoNumero['acao'], 'indisponivel'>, string> = {
  abrir: 'Conversa',
  iniciar: 'Iniciar conversa',
}

/**
 * Troca o número (conexão) da conversa com o lead. Fica no cabeçalho do chat, ao lado do nome.
 * Com a linha do nome estreita (`@container` de menos de 32rem: celular ou chat apertado), o gatilho é
 * compacto (ponto de status + seta) e o nome do número aparece só no menu.
 */
export function SeletorNumero({
  opcoes,
  atual,
  aoEscolher,
  variante = 'caixa',
}: {
  /** `texto`: gatilho só com o nome e a seta ("Nativa ▾"), embaixo do nome do lead. */
  variante?: 'caixa' | 'texto'
  opcoes: OpcaoNumero[]
  /** conexaoId em uso (conversa aberta ou nova conversa). */
  atual: string
  aoEscolher: (opcao: OpcaoNumero) => void
}) {
  const escolheu = useRef(false)
  const selecionada = opcoes.find((o) => o.conexaoId === atual)
  if (!selecionada) return null
  return (
    <Menu>
      <MenuTrigger
        aria-label={`Número: ${selecionada.nome}. Trocar número`}
        data-variante={variante}
        className={
          variante === 'texto'
            ? 'relative inline-flex max-w-full items-center gap-1 rounded-[4px] text-xs font-medium text-texto-2 after:absolute after:-inset-x-1 after:-inset-y-1.5 hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco pointer-coarse:after:-inset-y-3'
            : 'inline-flex h-7 min-w-20 max-w-44 shrink-[10] items-center gap-1.5 rounded-ui border border-borda bg-superficie px-2 text-xs font-medium text-texto-2 hover:bg-hover hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco data-[state=open]:bg-hover pointer-coarse:h-11 @max-lg:min-w-11 @max-lg:shrink-0 @max-lg:justify-center @max-lg:gap-1'
        }
      >
        <PontoStatus status={selecionada.status} />
        {/* Caixa numa linha estreita (celular, chat apertado): só o ponto; o nome do número fica no menu. */}
        <span className={cn('truncate', variante === 'caixa' && '@max-lg:sr-only')}>{selecionada.nome}</span>
        <ChevronDown className="size-3.5 shrink-0 text-texto-3" aria-hidden />
      </MenuTrigger>
      <MenuContent
        align="start"
        className="w-72"
        onCloseAutoFocus={(e) => {
          // Depois de trocar de número, o foco vai para a caixa de mensagem (e não volta ao seletor).
          if (!escolheu.current) return
          escolheu.current = false
          e.preventDefault()
          requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Mensagem"]')?.focus())
        }}
      >
        <MenuLabel className="text-xs font-semibold text-texto-3">Conversar pelo número</MenuLabel>
        {opcoes.map((o) => {
          const ativo = o.conexaoId === atual
          const detalhe = o.acao === 'indisponivel' ? o.motivo : ROTULO_ACAO[o.acao]
          return (
            <MenuItem
              key={o.conexaoId}
              disabled={o.acao === 'indisponivel'}
              onSelect={() => {
                if (ativo) return
                escolheu.current = true
                aoEscolher(o)
              }}
              className="h-auto min-h-11 py-1.5"
            >
              <PontoStatus status={o.status} />
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate', ativo && 'font-semibold')}>{o.nome}</span>
                <span className="block truncate text-xs text-texto-3">
                  {o.numero ? `${formatarTelefone(o.numero)} · ` : ''}
                  {detalhe}
                </span>
              </span>
              {ativo ? <Check aria-label="Em uso" /> : null}
            </MenuItem>
          )
        })}
      </MenuContent>
    </Menu>
  )
}
