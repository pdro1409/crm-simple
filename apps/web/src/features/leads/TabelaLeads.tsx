import type { KeyboardEvent, SyntheticEvent } from 'react'
import { ArrowDown, MoreHorizontal, Trash2 } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatarTelefone, nomeOuTelefone, tempoRelativo } from '@/lib/formato'
import type { Conexao, Membro, Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { SeloAniversario } from '../ficha/SeloAniversario'
import { ListaTags } from '../tags/componentes'
import { SubmenuAtendente } from '../atendimento/SubmenuAtendente'
import { conversaParaAtendente } from '../atendimento/situacao'
import { formatarBRL } from '../negocios/formato'
import { conversaMaisRecente, dataCadastro, type Ordem } from './filtros'
import type { LinhaLeadDados } from './hooks'

export type MapasLeads = {
  tags: Map<string, Tag>
  membros: Map<string, Pick<Membro, 'usuario_id' | 'nome'>>
  conexoes: Map<string, Pick<Conexao, 'id' | 'nome'>>
  /** foto_path → URL assinada (opcional: sem ela, o avatar mostra as iniciais). */
  fotos?: Map<string, string>
}

/** Larguras fixas: a linha não muda de tamanho entre páginas. O nome ocupa o resto. `ordem`: cabeçalho que ordena. */
const COLUNAS: { rotulo: string; classe: string; ordem?: Ordem }[] = [
  { rotulo: 'Nome', classe: '' },
  { rotulo: 'Telefone', classe: 'w-[136px]' },
  { rotulo: 'Ganho', classe: 'w-[124px] text-right', ordem: 'ganho' },
  { rotulo: 'Em aberto', classe: 'w-[124px] text-right', ordem: 'em_aberto' },
  { rotulo: 'Tags', classe: 'w-[160px]' },
  { rotulo: 'Responsável', classe: 'w-[132px]' },
  { rotulo: 'Conexão', classe: 'w-[120px]' },
  { rotulo: 'Última mensagem', classe: 'w-[124px]' },
  { rotulo: 'Cadastrado em', classe: 'w-[112px]' },
]

const VAZIO = <span className="text-texto-3">—</span>

/** O que a linha oferece além de abrir a ficha. */
export type AcoesLinha = {
  /** `leads.excluir`: coluna de ações com "Excluir lead". */
  aoExcluir?: (lead: LinhaLeadDados, nome: string) => void
  /** `mensagens.ver`: "Atendente ▸" no menu da linha (lead com conversa visível). */
  podeAtribuir?: boolean
}

const ACOES_PADRAO: AcoesLinha = {}

export function TabelaLeads({
  itens,
  mapas,
  carregando,
  agora,
  acoes = ACOES_PADRAO,
  className,
  aoAbrir,
  ordem,
  aoOrdenar,
}: {
  itens: LinhaLeadDados[]
  mapas: MapasLeads
  /** Abre a ficha do lead. */
  aoAbrir: (leadId: string) => void
  /** Ordem atual: marca o cabeçalho de Ganho ou Em aberto. */
  ordem?: Ordem
  /** Clique no cabeçalho de Ganho ou Em aberto ordena por ele (maior primeiro). */
  aoOrdenar?: (ordem: Ordem) => void
  /** Mostra 10 linhas de esqueleto no lugar dos itens. */
  carregando?: boolean
  agora?: Date
  acoes?: AcoesLinha
  className?: string
}) {
  const comAcoes = Boolean(acoes.aoExcluir || acoes.podeAtribuir)
  return (
    <Table className={cn('min-w-[1200px] table-fixed text-[13px]', className)}>
      <TableHeader className="sticky top-0 z-10 bg-superficie-2 shadow-[inset_0_-1px_0_var(--color-borda)] [&_tr]:border-b-0">
        <TableRow className="hover:bg-transparent">
          {COLUNAS.map((c, i) => (
            <TableHead
              key={c.rotulo}
              scope="col"
              aria-sort={c.ordem && ordem === c.ordem ? 'descending' : undefined}
              className={cn('h-9 text-xs font-medium text-texto-2', c.classe, i === 0 && 'pl-5')}
            >
              {c.ordem && aoOrdenar ? (
                <button
                  type="button"
                  onClick={() => aoOrdenar(c.ordem!)}
                  title={`Ordenar por ${c.rotulo}`}
                  className={cn(
                    'inline-flex h-7 items-center gap-1 rounded-[5px] px-1 -mx-1 hover:text-texto focus-visible:outline-2 focus-visible:outline-foco',
                    ordem === c.ordem && 'text-texto',
                  )}
                >
                  {ordem === c.ordem ? <ArrowDown aria-hidden className="size-3.5" /> : null}
                  {c.rotulo}
                </button>
              ) : (
                c.rotulo
              )}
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
          : itens.map((l) => <LinhaLead key={l.id} lead={l} mapas={mapas} agora={agora} acoes={acoes} aoAbrir={aoAbrir} />)}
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
  aoAbrir,
}: {
  lead: LinhaLeadDados
  mapas: MapasLeads
  agora?: Date
  acoes?: AcoesLinha
  aoAbrir: (leadId: string) => void
}) {
  const conversa = conversaMaisRecente(lead.conversas)
  const nome = nomeOuTelefone(lead.nome, lead.telefone)
  const tags = lead.lead_tags.map((t) => mapas.tags.get(t.tag_id)).filter((t): t is Tag => Boolean(t))
  const responsavel = conversa?.responsavel_id ? mapas.membros.get(conversa.responsavel_id) : undefined
  const conexao = conversa ? mapas.conexoes.get(conversa.conexao_id) : undefined
  // "Atendente ▸": a conversa aberta ou em espera mais recente (a mesma escolha da API); nenhuma = item desligado.
  const alvo = conversaParaAtendente(lead.conversas)

  function aoTeclar(e: KeyboardEvent<HTMLTableRowElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      aoAbrir(lead.id)
    }
  }

  return (
    <TableRow
      onClick={() => aoAbrir(lead.id)}
      onKeyDown={aoTeclar}
      tabIndex={0}
      aria-label={`Abrir ficha de ${nome}`}
      data-sem-conversa={conversa ? undefined : ''}
      className="h-[52px] cursor-pointer border-borda hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primaria-traco"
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
          <SeloAniversario dia={lead.aniversario_dia} mes={lead.aniversario_mes} agora={agora} />
        </div>
      </TableCell>
      <TableCell className="tabular-nums text-texto-2">{formatarTelefone(lead.telefone)}</TableCell>
      <CelulaValor valor={lead.totais.ganho} />
      <CelulaValor valor={lead.totais.em_aberto} />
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
      {acoes.aoExcluir || acoes.podeAtribuir ? (
        <TableCell className="pr-3" onClick={parar} onKeyDown={parar}>
          {acoes.aoExcluir || (acoes.podeAtribuir && conversa) ? (
            <Menu>
              <MenuTrigger asChild>
                <Button variant="fantasma" tamanho="icone-sm" aria-label={`Ações de ${nome}`}>
                  <MoreHorizontal />
                </Button>
              </MenuTrigger>
              <MenuContent align="end" className="w-48">
                {acoes.podeAtribuir && conversa ? (
                  <SubmenuAtendente
                    leadId={lead.id}
                    nomeLead={nome}
                    conexaoId={alvo?.conexao_id ?? null}
                    responsavelId={alvo?.responsavel_id ?? null}
                    bloqueado={!alvo}
                  />
                ) : null}
                {acoes.aoExcluir && acoes.podeAtribuir && conversa ? <MenuSeparator /> : null}
                {acoes.aoExcluir ? (
                  <MenuItem destrutivo onSelect={() => acoes.aoExcluir?.(lead, nome)}>
                    <Trash2 /> Excluir lead
                  </MenuItem>
                ) : null}
              </MenuContent>
            </Menu>
          ) : null}
        </TableCell>
      ) : null}
    </TableRow>
  )
}

/** Valor em R$ alinhado à direita; zero vira "—". */
function CelulaValor({ valor }: { valor: number }) {
  return (
    <TableCell className="text-right tabular-nums">
      {valor > 0 ? <span className="block truncate" title={formatarBRL(valor)}>{formatarBRL(valor)}</span> : VAZIO}
    </TableCell>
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
        <Skeleton className="ml-auto h-3.5 w-16" />
      </TableCell>
      <TableCell>
        <Skeleton className="ml-auto h-3.5 w-16" />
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
