import { useRef, useState, type ReactNode } from 'react'
import { Archive, ArchiveRestore, Check, CircleCheck, FolderClock, MoreVertical, Phone, Play, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Dica } from '@/components/ui/tooltip'
import type { Conversa } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { PontoStatus } from '../conexoes/status'
import type { OpcaoNumero } from '../mensagens/seletor-numero'
import { ConteudoEspera } from './ConteudoEspera'
import { MENU_POR_SITUACAO } from './situacao'
import { useAcaoSituacao, useColocarEmEspera, useFinalizar } from './hooks'

type Situacao = Conversa['situacao']

/** Seletor de número dentro do `⋮` (celular): as mesmas opções do `SeletorNumero` do cabeçalho. */
export type NumeroNoMenu = {
  opcoes: OpcaoNumero[]
  atual: string
  aoEscolher: (o: OpcaoNumero) => void
}

const CLASSE_FINALIZAR = 'border-primaria-traco text-primaria-texto hover:border-primaria-traco hover:bg-primaria-suave'

/**
 * Lado direito do cabeçalho do chat: `#N`, o botão da situação e o `⋮`. No celular o botão fica só com o ícone
 * (o nome continua para o leitor de tela), o `#N` vai para baixo do nome (fica com o `Chat`) e o seletor de número
 * entra no `⋮`. Sem `podeAgir` (sem `mensagens.enviar`, ou conversa com outra pessoa), só o `#N`.
 */
export function AcoesSituacao({
  conversaId,
  situacao,
  numeroAtendimento,
  podeAgir,
  numero,
}: {
  conversaId: string
  situacao: Situacao
  numeroAtendimento?: number | null
  podeAgir: boolean
  numero?: NumeroNoMenu
}) {
  const finalizar = useFinalizar()
  const espera = useColocarEmEspera()
  const retomar = useAcaoSituacao('retomar')
  const reabrir = useAcaoSituacao('reabrir')
  const arquivar = useAcaoSituacao('arquivar')
  const desarquivar = useAcaoSituacao('desarquivar')
  const [esperaAberta, setEsperaAberta] = useState(false)
  // "Em espera…" abre o popover só depois que o menu fecha (o foco devolvido ao ⋮ fecharia o popover).
  const abrirEspera = useRef(false)

  const itens = podeAgir ? MENU_POR_SITUACAO[situacao] : []
  const comNumero = Boolean(numero && numero.opcoes.length > 0)

  let principal: ReactNode = null
  if (podeAgir) {
    if (situacao === 'aberta') {
      principal = (
        <BotaoSituacao
          rotulo="Finalizar"
          icone={<CircleCheck />}
          carregando={finalizar.isPending}
          onClick={() => finalizar.mutate(conversaId)}
          className={CLASSE_FINALIZAR}
        />
      )
    } else if (situacao === 'em_espera') {
      principal = <BotaoSituacao rotulo="Retomar" icone={<Play />} carregando={retomar.isPending} onClick={() => retomar.mutate(conversaId)} />
    } else if (situacao === 'finalizada') {
      principal = <BotaoSituacao rotulo="Reabrir" icone={<RotateCcw />} carregando={reabrir.isPending} onClick={() => reabrir.mutate(conversaId)} />
    } else {
      principal = (
        <BotaoSituacao
          rotulo="Desarquivar"
          icone={<ArchiveRestore />}
          carregando={desarquivar.isPending}
          onClick={() => desarquivar.mutate(conversaId)}
        />
      )
    }
  }

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {numeroAtendimento ? (
        <span className="text-[13px] tabular-nums text-texto-3 max-md:hidden" data-testid="numero-atendimento">
          #{numeroAtendimento}
        </span>
      ) : null}
      {principal}
      {itens.length > 0 || comNumero ? (
        <Popover open={esperaAberta} onOpenChange={setEsperaAberta}>
          <PopoverAnchor asChild>
            <span className={cn('inline-flex', itens.length === 0 && 'md:hidden')}>
              <Menu>
                <Dica texto="Mais ações" lado="bottom">
                  <MenuTrigger asChild>
                    <Button variant="fantasma" tamanho="icone" aria-label="Mais ações da conversa">
                      <MoreVertical />
                    </Button>
                  </MenuTrigger>
                </Dica>
                <MenuContent
                  align="end"
                  className="w-56"
                  onCloseAutoFocus={(e) => {
                    if (!abrirEspera.current) return
                    abrirEspera.current = false
                    e.preventDefault()
                    setEsperaAberta(true)
                  }}
                >
                  {itens.map((item) =>
                    item === 'finalizar' ? (
                      <MenuItem key={item} onSelect={() => finalizar.mutate(conversaId)}>
                        <CircleCheck /> Finalizar
                      </MenuItem>
                    ) : item === 'espera' ? (
                      <MenuItem
                        key={item}
                        onSelect={() => {
                          abrirEspera.current = true
                        }}
                      >
                        <FolderClock /> Em espera…
                      </MenuItem>
                    ) : (
                      <MenuItem key={item} onSelect={() => arquivar.mutate(conversaId)}>
                        <Archive /> Arquivar
                      </MenuItem>
                    ),
                  )}
                  {comNumero && numero ? (
                    <div className="md:hidden">
                      {itens.length > 0 ? <MenuSeparator /> : null}
                      <MenuSub>
                        <MenuSubTrigger>
                          <Phone /> Número
                        </MenuSubTrigger>
                        <MenuSubContent className="w-64">
                          {numero.opcoes.map((o) => {
                            const ativo = o.conexaoId === numero.atual
                            return (
                              <MenuItem
                                key={o.conexaoId}
                                disabled={o.acao === 'indisponivel'}
                                onSelect={() => {
                                  if (!ativo) numero.aoEscolher(o)
                                }}
                              >
                                <PontoStatus status={o.status} />
                                <span className={cn('min-w-0 flex-1 truncate', ativo && 'font-semibold')}>{o.nome}</span>
                                {ativo ? <Check aria-label="Em uso" /> : null}
                              </MenuItem>
                            )
                          })}
                        </MenuSubContent>
                      </MenuSub>
                    </div>
                  ) : null}
                </MenuContent>
              </Menu>
            </span>
          </PopoverAnchor>
          <PopoverContent align="end" className="w-64 p-0">
            <ConteudoEspera
              enviando={espera.isPending}
              aoEscolher={(ate) =>
                espera.mutate({ conversaId, ate }, { onSuccess: () => setEsperaAberta(false) })
              }
            />
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  )
}

function BotaoSituacao({
  rotulo,
  icone,
  carregando,
  onClick,
  className,
}: {
  rotulo: string
  icone: ReactNode
  carregando: boolean
  onClick: () => void
  className?: string
}) {
  return (
    <Button
      variant="secundaria"
      tamanho="sm"
      carregando={carregando}
      onClick={onClick}
      className={cn('max-md:size-9 max-md:px-0 max-md:pointer-coarse:size-11', className)}
    >
      {icone}
      <span className="max-md:sr-only">{rotulo}</span>
    </Button>
  )
}
