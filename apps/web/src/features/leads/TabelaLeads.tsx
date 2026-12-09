import type { KeyboardEvent, SyntheticEvent } from 'react'
import { useNavigate } from 'react-router'
import { MoreHorizontal, Trash2 } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatarTelefone, nomeOuTelefone, tempoRelativo } from '@/lib/formato'
import type { Conexao, Etapa, Funil, Membro, Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { ListaTags } from '../tags/componentes'
import { conversaMaisRecente, dataCadastro } from './filtros'
import type { LinhaLeadDados } from './hooks'

export type MapasLeads = {
  etapas: Map<string, Etapa & { funil: Funil }>
  tags: Map<string, Tag>
  membros: Map<string, Pick<Membro, 'usuario_id' | 'nome'>>
  conexoes: Map<string, Pick<Conexao, 'id' | 'nome'>>
  /** foto_path → URL assinada (opcional: sem ela, o avatar mostra as iniciais). */
  fotos?: Map<string, string>
}

const COR_TIPO = { normal: 'bg-etapa-normal', ganho: 'bg-etapa-ganho', perdido: 'bg-etapa-perdido' } as const

/** Larguras fixas: a linha não muda de tamanho entre páginas. O nome ocupa o resto. */
const COLUNAS = [
  { rotulo: 'Nome', classe: '' },
  { rotulo: 'Telefone', classe: 'w-[136px]' },
  { rotulo: 'Funil · Etapa', classe: 'w-[176px]' },
  { rotulo: 'Tags', classe: 'w-[160px]' },
  { rotulo: 'Responsável', classe: 'w-[132px]' },
  { rotulo: 'Conexão', classe: 'w-[120px]' },
  { rotulo: 'Última mensagem', classe: 'w-[124px]' },
  { rotulo: 'Cadastrado em', classe: 'w-[112px]' },
] as const

const VAZIO = <span className="text-texto-3">—</span>

/** O que a linha oferece além de abrir a conversa. */
export type AcoesLinha = {
  /** `mensagens.ver`: clicar na linha abre a conversa. */
  podeAbrir: boolean
  /** `leads.excluir`: coluna de ações com "Excluir lead". */
  aoExcluir?: (lead: LinhaLeadDados, nome: string) => void
}

const ACOES_PADRAO: AcoesLinha = { podeAbrir: true }

export function TabelaLeads({
  itens,
  mapas,
  carregando,
  agora,
  acoes = ACOES_PADRAO,
  className,
}: {
  itens: LinhaLeadDados[]
  mapas: MapasLeads
  /** Mostra 10 linhas de esqueleto no lugar dos itens. */
  carregando?: boolean
  agora?: Date
  acoes?: AcoesLinha
  className?: string
}) {
  const comAcoes = Boolean(acoes.aoExcluir)
  return (
    <Table className={cn('min-w-[1080px] table-fixed text-[13px]', className)}>
      <TableHeader className="sticky top-0 z-10 bg-superficie-2 shadow-[inset_0_-1px_0_var(--color-borda)] [&_tr]:border-b-0">
        <TableRow className="hover:bg-transparent">
          {COLUNAS.map((c, i) => (
            <TableHead
              key={c.rotulo}
              scope="col"
              className={cn('h-9 text-xs font-medium text-texto-2', c.classe, i === 0 && 'pl-5')}
            >
              {c.rotulo}
            </TableHead>
          ))}
          {comAcoes ? (
            <TableHead scope="col" className="h-9 w-12">
              <span className="sr-only">Ações</span>
            </TableHead>
          ) : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {carregando
          ? Array.from({ length: 10 }, (_, i) => <LinhaEsqueleto key={i} comAcoes={comAcoes} />)
          : itens.map((l) => <LinhaLead key={l.id} lead={l} mapas={mapas} agora={agora} acoes={acoes} />)}
      </TableBody>
    </Table>
  )
}

const parar = (e: SyntheticEvent) => e.stopPropagation()

export function LinhaLead({
  lead,
  mapas,
  agora,
  acoes = ACOES_PADRAO,
}: {
  lead: LinhaLeadDados
  mapas: MapasLeads
  agora?: Date
  acoes?: AcoesLinha
}) {
  const navigate = useNavigate()
  const conversa = conversaMaisRecente(lead.conversas)
  const nome = nomeOuTelefone(lead.nome, lead.telefone)
  const etapa = mapas.etapas.get(lead.etapa_id)
  const tags = lead.lead_tags.map((t) => mapas.tags.get(t.tag_id)).filter((t): t is Tag => Boolean(t))
  const responsavel = conversa?.responsavel_id ? mapas.membros.get(conversa.responsavel_id) : undefined
  const conexao = conversa ? mapas.conexoes.get(conversa.conexao_id) : undefined
  const destino = conversa && acoes.podeAbrir ? `/mensagens/${conversa.id}` : null

  function abrir() {
    if (destino) void navigate(destino)
  }
  function aoTeclar(e: KeyboardEvent<HTMLTableRowElement>) {
    if (e.key === 'Enter' && destino) {
      e.preventDefault()
      abrir()
    }
  }

  return (
    <TableRow
      onClick={destino ? abrir : undefined}
      onKeyDown={destino ? aoTeclar : undefined}
      tabIndex={destino ? 0 : undefined}
      aria-label={destino ? `Abrir conversa de ${nome}` : undefined}
      data-sem-conversa={destino ? undefined : ''}
      className={cn(
        'h-[52px] border-borda hover:bg-hover',
        destino &&
          'cursor-pointer focus-visible:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primaria',
      )}
    >
      <TableCell className="pl-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar
            nome={nome}
            semente={lead.id}
            src={lead.foto_path ? mapas.fotos?.get(lead.foto_path) : null}
            className="size-8 text-[11px]"
          />
          <span className="truncate font-medium text-texto" title={nome}>
            {nome}
          </span>
        </div>
      </TableCell>
      <TableCell className="tabular-nums text-texto-2">{formatarTelefone(lead.telefone)}</TableCell>
      <TableCell>
        {etapa ? (
          <div className="flex min-w-0 items-center gap-1.5" title={`${etapa.funil.nome} · ${etapa.nome}`}>
            <span aria-hidden className={cn('size-2 shrink-0 rounded-full', COR_TIPO[etapa.tipo])} />
            <span className="truncate">
              <span className="text-texto-2">{etapa.funil.nome} · </span>
              {etapa.nome}
            </span>
          </div>
        ) : (
          VAZIO
        )}
      </TableCell>
      <TableCell>
        {tags.length ? (
          <div className="overflow-hidden [&>div]:flex-nowrap">
            <ListaTags tags={tags} max={2} />
          </div>
        ) : (
          VAZIO
        )}
      </TableCell>
      <TableCell>
        <span className="block truncate" title={responsavel?.nome}>
          {responsavel?.nome ?? VAZIO}
        </span>
      </TableCell>
      <TableCell>
        <span className="block truncate text-texto-2" title={conexao?.nome}>
          {conexao?.nome ?? VAZIO}
        </span>
      </TableCell>
      <TableCell className="tabular-nums text-texto-2">
        {lead.ultima_mensagem_em ? tempoRelativo(lead.ultima_mensagem_em, agora) : VAZIO}
      </TableCell>
      <TableCell className="tabular-nums text-texto-2">{dataCadastro(lead.criado_em)}</TableCell>
      {acoes.aoExcluir ? (
        <TableCell className="pr-3" onClick={parar} onKeyDown={parar}>
          <Menu>
            <MenuTrigger asChild>
              <Button variant="fantasma" tamanho="icone-sm" aria-label={`Ações de ${nome}`}>
                <MoreHorizontal />
              </Button>
            </MenuTrigger>
            <MenuContent align="end" className="w-48">
              <MenuItem destrutivo onSelect={() => acoes.aoExcluir?.(lead, nome)}>
                <Trash2 /> Excluir lead
              </MenuItem>
            </MenuContent>
          </Menu>
        </TableCell>
      ) : null}
    </TableRow>
  )
}

const LARGURAS_ESQUELETO = ['w-24', 'w-20', 'w-16', 'w-12', 'w-16'] as const

function LinhaEsqueleto({ comAcoes }: { comAcoes: boolean }) {
  return (
    <TableRow className="h-[52px] border-borda hover:bg-transparent">
      <TableCell className="pl-5">
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="h-3.5 w-36" />
        </div>
      </TableCell>
      <TableCell>
        <Skeleton className="h-3.5 w-24" />
      </TableCell>
      <TableCell>
        <Skeleton className="h-3.5 w-32" />
      </TableCell>
      {LARGURAS_ESQUELETO.map((w, i) => (
        <TableCell key={i}>
          <Skeleton className={cn('h-3.5', w)} />
        </TableCell>
      ))}
      {comAcoes ? <TableCell /> : null}
    </TableRow>
  )
}
