import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { Atendente, Dashboard } from './dados'
import { formatarBRL, formatarDuracao, formatarInteiro, formatarPercentual } from './formato'

/** Moldura de bloco: título curto e conteúdo. */
export function Bloco({ titulo, extra, children, className }: { titulo: string; extra?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn('min-w-0 rounded-cartao border border-borda bg-superficie p-4 shadow-ui', className)}>
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={id} className="text-sm font-semibold">
          {titulo}
        </h2>
        {extra ? <div className="min-w-0 truncate text-xs text-texto-3">{extra}</div> : null}
      </header>
      {children}
    </section>
  )
}

function Numero({ rotulo, valor, detalhe }: { rotulo: string; valor: string; detalhe?: string }) {
  return (
    <div className="min-w-0 rounded-cartao border border-borda bg-superficie px-4 py-3 shadow-ui">
      <dt className="truncate text-xs text-texto-2">{rotulo}</dt>
      <dd className="mt-1 truncate text-xl font-semibold tabular-nums tracking-tight" title={valor}>
        {valor}
      </dd>
      {detalhe ? <dd className="mt-0.5 truncate text-xs tabular-nums text-texto-3">{detalhe}</dd> : null}
    </div>
  )
}

const plural = (n: number, um: string, varios: string) => `${formatarInteiro(n)} ${n === 1 ? um : varios}`

export function Numeros({ numeros: n }: { numeros: Dashboard['numeros'] }) {
  return (
    <dl aria-label="Números do período" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <Numero rotulo="Leads novos" valor={formatarInteiro(n.leadsNovos)} />
      <Numero rotulo="Atendimentos" valor={formatarInteiro(n.atendimentos)} />
      <Numero rotulo="Negócios ganhos" valor={formatarInteiro(n.ganhos.quantidade)} detalhe={formatarBRL(n.ganhos.valor)} />
      <Numero rotulo="Ticket médio" valor={n.ticketMedio === null ? '—' : formatarBRL(n.ticketMedio)} />
      <Numero
        rotulo="Conversão"
        valor={n.conversao === null ? '—' : formatarPercentual(n.conversao)}
        detalhe={`${plural(n.ganhos.quantidade, 'ganho', 'ganhos')} · ${plural(n.perdidos, 'perdido', 'perdidos')}`}
      />
      <Numero
        rotulo="Em aberto agora"
        valor={formatarBRL(n.emAberto.valor)}
        detalhe={plural(n.emAberto.quantidade, 'negócio', 'negócios')}
      />
    </dl>
  )
}

export function PrimeiraResposta({ dados }: { dados: Dashboard['primeiraResposta'] }) {
  return (
    <Bloco titulo="1ª resposta">
      <p className="text-2xl font-semibold tabular-nums tracking-tight">
        {dados.mediana === null ? '—' : formatarDuracao(dados.mediana)}
      </p>
      <p className="text-xs text-texto-3">Mediana</p>
      <dl className="mt-3 flex items-baseline justify-between gap-3 border-t border-borda pt-3 text-[13px]">
        <dt className="text-texto-2">Respondidas</dt>
        <dd className="tabular-nums">
          {formatarInteiro(dados.respostas)} de {formatarInteiro(dados.esperas)}
        </dd>
      </dl>
    </Bloco>
  )
}

export function FunilAgora({ funil, nomeFunil }: { funil: Dashboard['funilAgora']; nomeFunil: string | null }) {
  if (!funil) {
    return (
      <Bloco titulo="Funil agora">
        <p className="py-4 text-center text-[13px] text-texto-3">Nenhum funil</p>
      </Bloco>
    )
  }
  const maximo = Math.max(0, ...funil.etapas.map((e) => e.quantidade))
  return (
    <Bloco titulo="Funil agora" extra={nomeFunil}>
      {funil.etapas.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-texto-3">Nenhuma etapa aberta</p>
      ) : (
        <ul className="flex flex-col gap-2.5" aria-label={`Negócios abertos por etapa${nomeFunil ? ` · ${nomeFunil}` : ''}`}>
          {funil.etapas.map((e) => (
            <li key={e.etapaId} className="text-[13px]">
              <div className="mb-1 flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate" title={e.nome}>
                  {e.nome}
                </span>
                <span className="shrink-0 tabular-nums text-texto-2">
                  <span className="font-semibold text-texto">{formatarInteiro(e.quantidade)}</span> · {formatarBRL(e.valor)}
                </span>
              </div>
              <div className="h-2 w-full" aria-hidden>
                {e.quantidade > 0 ? (
                  <div
                    className="h-full rounded-r-[4px] bg-serie-1"
                    style={{ width: `max(4px, ${(e.quantidade / maximo) * 100}%)` }}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Bloco>
  )
}

export function RankingAtendentes({ atendentes }: { atendentes: Atendente[] }) {
  return (
    <Bloco titulo="Atendentes">
      {atendentes.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-texto-3">Nenhum atendente</p>
      ) : (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13px] tabular-nums">
            <thead className="text-xs text-texto-2">
              <tr className="border-b border-borda">
                <th scope="col" className="px-4 py-2 text-left font-medium">Atendente</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Mensagens</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Conversas</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Ganhos</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Valor ganho</th>
                <th scope="col" className="px-4 py-2 text-right font-medium">1ª resposta</th>
              </tr>
            </thead>
            <tbody>
              {atendentes.map((a) => (
                <tr key={a.usuarioId} className="border-b border-borda last:border-0">
                  <th scope="row" className="max-w-48 truncate px-4 py-2 text-left font-medium" title={a.nome}>
                    {a.nome}
                  </th>
                  <td className="px-3 py-2 text-right">{formatarInteiro(a.mensagensEnviadas)}</td>
                  <td className="px-3 py-2 text-right">{formatarInteiro(a.conversasAtendidas)}</td>
                  <td className="px-3 py-2 text-right">{formatarInteiro(a.ganhos.quantidade)}</td>
                  <td className="px-3 py-2 text-right">{formatarBRL(a.ganhos.valor)}</td>
                  <td className="px-4 py-2 text-right">
                    {a.primeiraRespostaMediana === null ? '—' : formatarDuracao(a.primeiraRespostaMediana)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Bloco>
  )
}
