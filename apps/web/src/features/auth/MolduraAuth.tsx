import type { ReactNode } from 'react'
import { Avatar } from '@/components/ui/avatar'
import { Contador } from '@/components/ui/badge'
import { Logo } from '@/components/logo'
import type { CorTag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { TagChip } from '../tags/componentes'

/**
 * Moldura das telas de entrada: formulário enxuto à esquerda e, a partir de `lg`,
 * painel azul com uma frase e uma prévia do produto feita com os próprios componentes.
 */
export function MolduraAuth({
  titulo,
  descricao,
  children,
  rodape,
}: {
  titulo: string
  descricao?: ReactNode
  children: ReactNode
  rodape?: ReactNode
}) {
  return (
    <div className="grid min-h-full bg-superficie lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <main className="flex min-h-full flex-col px-6 py-6 sm:px-10 sm:py-8">
        <Logo />
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[360px]">
            <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
            {descricao ? <div className="mt-1.5 text-sm text-texto-2">{descricao}</div> : null}
            <div className="mt-7">{children}</div>
            {rodape ? <div className="mt-6 text-[13px] text-texto-2">{rodape}</div> : null}
          </div>
        </div>
        <p className="text-xs text-texto-3">Atendy CRM · acesso por convite da sua empresa</p>
      </main>
      <PainelMarca />
    </div>
  )
}

export function PainelMarca() {
  return (
    <aside aria-hidden className="relative hidden overflow-hidden bg-marca-fundo lg:flex lg:flex-col lg:justify-center lg:px-14 xl:px-20">
      <div className="max-w-lg">
        <p className="text-[13px] font-medium text-marca-texto">CRM de atendimento pelo WhatsApp</p>
        <p className="mt-3 text-[32px] font-semibold leading-[1.15] tracking-tight text-sobre-primaria xl:text-4xl">
          Todo lead no lugar certo, direto do WhatsApp.
        </p>
        <p className="mt-4 text-[15px] leading-6 text-marca-texto">
          Inbox da equipe, funil que se organiza sozinho e o histórico de cada cliente num só lugar.
        </p>
      </div>
      <div className="relative mt-12 -mr-24 xl:-mr-10" inert>
        <PreviaProduto />
      </div>
    </aside>
  )
}

const CONVERSAS: { nome: string; previa: string; hora: string; naoLidas: number; ativa?: boolean }[] = [
  { nome: 'Mariana Albuquerque', previa: 'Consegue me mandar o orçamento hoje?', hora: '13:54', naoLidas: 2, ativa: true },
  { nome: 'Rafael Tavares', previa: 'Perfeito, pode agendar para quinta.', hora: '13:41', naoLidas: 0 },
  { nome: 'Clínica Bem Viver', previa: 'Vocês atendem aos sábados?', hora: '12:07', naoLidas: 1 },
  { nome: 'João Pedro Martins', previa: 'Obrigado pelo retorno!', hora: 'ontem', naoLidas: 0 },
]

const COLUNAS: { nome: string; total: number; cor: string; cards: { nome: string; tags: { nome: string; cor: CorTag }[] }[] }[] = [
  {
    nome: 'Novo',
    total: 12,
    cor: 'bg-etapa-normal',
    cards: [
      { nome: 'Mariana Albuquerque', tags: [{ nome: 'Orçamento', cor: 'azul' }] },
      { nome: 'Clínica Bem Viver', tags: [{ nome: 'Indicação', cor: 'roxo' }] },
    ],
  },
  {
    nome: 'Em atendimento',
    total: 7,
    cor: 'bg-etapa-normal',
    cards: [{ nome: 'Rafael Tavares', tags: [{ nome: 'Quente', cor: 'laranja' }, { nome: 'SP', cor: 'cinza' }] }],
  },
  {
    nome: 'Ganho',
    total: 31,
    cor: 'bg-etapa-ganho',
    cards: [{ nome: 'João Pedro Martins', tags: [{ nome: 'Cliente', cor: 'verde' }] }],
  },
]

/** Prévia estática do produto (dados fictícios), montada com Avatar, Contador e TagChip. */
function PreviaProduto() {
  return (
    <div className="grid w-[600px] grid-cols-[240px_1fr] overflow-hidden rounded-cartao border border-marca-detalhe bg-superficie shadow-flutuante">
      <div className="border-r border-borda">
        <div className="border-b border-borda px-3 py-2.5">
          <p className="text-[13px] font-semibold">Mensagens</p>
        </div>
        <ul>
          {CONVERSAS.map((c) => (
            <li key={c.nome} className={cn('flex gap-2.5 px-3 py-2.5', c.ativa && 'bg-hover')}>
              <Avatar nome={c.nome} className="size-8 text-[11px]" />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-xs font-semibold">{c.nome}</span>
                  <span className={cn('shrink-0 text-[10px]', c.naoLidas ? 'font-semibold text-primaria-texto' : 'text-texto-3')}>
                    {c.hora}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] text-texto-3">{c.previa}</span>
                  <Contador valor={c.naoLidas} className="h-4 min-w-4 px-1 text-[10px]" />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div className="bg-superficie-2 p-3">
        <p className="mb-2.5 text-[13px] font-semibold">Funil · Atendimento</p>
        <div className="grid grid-cols-3 gap-2">
          {COLUNAS.map((col) => (
            <div key={col.nome} className="min-w-0 rounded-ui bg-hover p-1.5">
              <div className={cn('mb-1.5 h-0.5 rounded-full', col.cor)} />
              <div className="mb-1.5 flex items-center justify-between gap-1 px-0.5">
                <span className="truncate text-[11px] font-semibold">{col.nome}</span>
                <span className="text-[10px] tabular-nums text-texto-3">{col.total}</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {col.cards.map((card) => (
                  <div key={card.nome} className="rounded-[6px] border border-borda bg-superficie p-1.5 shadow-ui">
                    <p className="truncate text-[11px] font-medium">{card.nome}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {card.tags.map((t) => (
                        <TagChip key={t.nome} tag={t} className="h-4 px-1 text-[10px]" />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
