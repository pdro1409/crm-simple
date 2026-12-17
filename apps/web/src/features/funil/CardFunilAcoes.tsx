import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Plus, Tags } from 'lucide-react'
import { Command } from 'cmdk'
import { toast } from 'sonner'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { CorTag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { useMapaCargosConta } from '../cargos/hooks'
import { useMembros } from '../config/hooks'
import { useTransferir } from '../mensagens/hooks-conversas'
import { useAcessoConexao, useAplicarTag, useRemoverTag } from '../mensagens/hooks-lead'
import { podeReceberConversa } from '../permissoes/acoes'
import { SeletorCor, TagChip } from '../tags/componentes'
import { useTags } from '../tags/hooks'
import { bloquear, ESTILO_ICONE_CARD } from './card-util'
import { PREFIXO_COLUNAS } from './hooks-quadro'

/**
 * "Sem atendente" como link (exceção visual do funil): abre a lista de quem pode receber a conversa,
 * pela mesma regra do Transferir do painel do lead (`POST /conversas/:id/transferir`).
 */
export function LinkSemAtendente({ conversaId, conexaoId, nome }: { conversaId: string; conexaoId: string | null; nome: string }) {
  const [aberto, setAberto] = useState(false)
  return (
    <Menu open={aberto} onOpenChange={setAberto}>
      <MenuTrigger asChild>
        <button
          type="button"
          {...bloquear}
          aria-label={`Sem atendente: escolher atendente para ${nome}`}
          className={cn(
            'relative min-w-0 truncate rounded-sm text-primaria-traco underline underline-offset-2 hover:text-primaria-traco-hover',
            'after:absolute after:-inset-x-1 after:-inset-y-1.5 pointer-coarse:after:-inset-y-3',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
          )}
        >
          Sem atendente
        </button>
      </MenuTrigger>
      <MenuContent {...bloquear} align="start" className="w-60">
        {aberto ? <CandidatosAtendente conversaId={conversaId} conexaoId={conexaoId} nome={nome} /> : null}
      </MenuContent>
    </Menu>
  )
}

function CandidatosAtendente({ conversaId, conexaoId, nome }: { conversaId: string; conexaoId: string | null; nome: string }) {
  const qc = useQueryClient()
  const membros = useMembros()
  const cargos = useMapaCargosConta()
  const acesso = useAcessoConexao(conexaoId ?? undefined)
  const transferir = useTransferir()
  const carregando = membros.isPending || (Boolean(conexaoId) && acesso.isPending)
  const candidatos = (membros.data ?? []).filter((m) =>
    podeReceberConversa(cargos.get(m.cargo_id), (acesso.data ?? []).includes(m.usuario_id)),
  )

  return (
    <>
      <MenuLabel className="text-xs font-medium text-texto-3">Atribuir a</MenuLabel>
      {carregando ? (
        <MenuItem disabled>Carregando…</MenuItem>
      ) : candidatos.length === 0 ? (
        <MenuItem disabled>Ninguém disponível</MenuItem>
      ) : (
        candidatos.map((m) => (
          <MenuItem
            key={m.usuario_id}
            onSelect={() =>
              transferir.mutate(
                { conversaId, usuarioId: m.usuario_id },
                {
                  onSuccess: () => {
                    toast.success(`${nome} agora com ${m.nome}`)
                    void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS] })
                  },
                },
              )
            }
          >
            <Avatar nome={m.nome} semente={m.usuario_id} className="size-5 text-[9px]" />
            <span className="truncate">{m.nome}</span>
          </MenuItem>
        ))
      )}
    </>
  )
}

/** Ícone de tags do card: abre a lista para marcar e desmarcar tags do lead (`leads.editar`). */
export function EditorTagsCard({ leadId, nome, aplicadas }: { leadId: string; nome: string; aplicadas: string[] }) {
  const [aberto, setAberto] = useState(false)
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <button type="button" {...bloquear} aria-label={`Editar tags de ${nome}`} title="Tags" className={ESTILO_ICONE_CARD}>
          <Tags className="size-4" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent {...bloquear} align="end" className="w-64 p-0">
        {aberto ? <ListaTagsCard leadId={leadId} aplicadas={aplicadas} /> : null}
      </PopoverContent>
    </Popover>
  )
}

function ListaTagsCard({ leadId, aplicadas }: { leadId: string; aplicadas: string[] }) {
  const { data: tags = [] } = useTags()
  const aplicar = useAplicarTag()
  const remover = useRemoverTag()
  // Marcação local até o quadro recarregar (Realtime de lead_tags).
  const [marcadas, setMarcadas] = useState(() => new Set(aplicadas))
  const [busca, setBusca] = useState('')
  const [criando, setCriando] = useState<string | null>(null)
  const [cor, setCor] = useState<CorTag>('azul')
  const termo = busca.trim()
  const existeIgual = tags.some((t) => t.nome.trim().toLowerCase() === termo.toLowerCase())

  function marcar(tagId: string, ligar: boolean) {
    setMarcadas((m) => {
      const n = new Set(m)
      if (ligar) n.add(tagId)
      else n.delete(tagId)
      return n
    })
  }

  function alternar(tagId: string) {
    const ligada = marcadas.has(tagId)
    marcar(tagId, !ligada)
    const voltar = { onError: () => marcar(tagId, ligada) }
    if (ligada) remover.mutate({ leadId, tagId }, voltar)
    else aplicar.mutate({ leadId, tagId }, voltar)
  }

  if (criando !== null) {
    return (
      <div className="flex flex-col gap-3 p-3">
        <p className="flex min-w-0 items-center gap-2 text-[13px] text-texto-2">
          Nova tag <TagChip tag={{ nome: criando, cor }} />
        </p>
        <SeletorCor valor={cor} aoMudar={setCor} />
        <div className="flex justify-end gap-2">
          <Button variant="fantasma" tamanho="sm" onClick={() => setCriando(null)}>
            Voltar
          </Button>
          <Button
            tamanho="sm"
            carregando={aplicar.isPending}
            onClick={() =>
              aplicar.mutate(
                { leadId, nome: criando, cor },
                {
                  onSuccess: () => {
                    setCriando(null)
                    setBusca('')
                  },
                },
              )
            }
          >
            Criar e aplicar
          </Button>
        </div>
      </div>
    )
  }

  return (
    <Command className="flex flex-col" label="Tags do lead">
      <Command.Input
        value={busca}
        onValueChange={setBusca}
        placeholder="Buscar ou criar tag"
        maxLength={40}
        className="h-10 border-b border-borda bg-transparent px-3 text-sm outline-none placeholder:text-texto-3"
      />
      <Command.List className="max-h-60 overflow-y-auto p-1">
        <Command.Empty className="px-2 py-2 text-[13px] text-texto-3">{termo ? null : 'Nenhuma tag'}</Command.Empty>
        {tags.map((t) => {
          const ligada = marcadas.has(t.id)
          return (
            <Command.Item
              key={t.id}
              value={`${t.nome} ${t.id}`}
              onSelect={() => alternar(t.id)}
              aria-checked={ligada}
              className="flex h-8 cursor-default items-center justify-between gap-2 rounded-[6px] px-2 text-sm data-[selected=true]:bg-hover pointer-coarse:h-11"
            >
              <TagChip tag={t} />
              {ligada ? <Check className="size-4 shrink-0 text-primaria-traco" aria-label="Aplicada" /> : null}
            </Command.Item>
          )
        })}
        {termo && !existeIgual ? (
          <Command.Item
            value={`__criar__ ${termo}`}
            forceMount
            onSelect={() => setCriando(termo)}
            className="flex h-8 cursor-default items-center gap-2 rounded-[6px] px-2 text-sm data-[selected=true]:bg-hover pointer-coarse:h-11"
          >
            <Plus className="size-3.5 text-texto-3" />
            Criar “{termo}”
          </Command.Item>
        ) : null}
      </Command.List>
    </Command>
  )
}
