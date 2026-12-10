import { useMemo, useState } from 'react'
import { UserPlus, X } from 'lucide-react'
import { toast } from 'sonner'
import { AvatarMembro } from '@/components/avatar-membro'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { mensagemDeErro } from '@/lib/api'
import { useEhAdmin, useEuObrigatorio } from '../auth/sessao'
import { useMapaCargosConta } from '../cargos/hooks'
import { useAlterarPessoaFunil, useFunilMembros, useMembros } from './hooks'

const rotuloPessoas = (n: number) => (n === 1 ? '1 pessoa' : `${n} pessoas`)

/** Botão da linha do funil: quantas pessoas estão nele; abre a lista. */
export function BotaoPessoasFunil({ funil }: { funil: { id: string; nome: string } }) {
  const [aberto, setAberto] = useState(false)
  const { data: vinculos } = useFunilMembros()
  const n = vinculos?.filter((v) => v.funil_id === funil.id).length
  return (
    <>
      <Button
        variant="secundaria"
        tamanho="sm"
        aria-label={`Pessoas em ${funil.nome}`}
        onClick={() => setAberto(true)}
      >
        {n === undefined ? 'Pessoas' : rotuloPessoas(n)}
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        {aberto ? <PessoasFunil funil={funil} aoFechar={() => setAberto(false)} /> : null}
      </Dialog>
    </>
  )
}

/**
 * "Pessoas neste funil": quem tem cargo com "Só os funis em que está" vê só os funis desta lista.
 * Para quem o cargo já vê todos os funis (ou é Administrador), a lista não muda nada: aparece a dica.
 * Só o Administrador inclui ou tira a si mesmo (a API recusa com 403): para os outros, a própria pessoa não aparece
 * em "Adicionar" e fica sem o botão de remover.
 */
export function PessoasFunil({ funil, aoFechar }: { funil: { id: string; nome: string }; aoFechar: () => void }) {
  const membros = useMembros()
  const vinculos = useFunilMembros()
  const cargos = useMapaCargosConta()
  const alterar = useAlterarPessoaFunil()
  const [escolhido, setEscolhido] = useState('')
  const eu = useEuObrigatorio()
  const admin = useEhAdmin()
  const mexeEm = (usuarioId: string) => admin || usuarioId !== eu.usuarioId

  const noFunil = useMemo(
    () => new Set((vinculos.data ?? []).filter((v) => v.funil_id === funil.id).map((v) => v.usuario_id)),
    [vinculos.data, funil.id],
  )
  const lista = (membros.data ?? []).filter((m) => noFunil.has(m.usuario_id))
  const fora = (membros.data ?? []).filter((m) => !noFunil.has(m.usuario_id) && mexeEm(m.usuario_id))

  /** O cargo ignora a lista (vê todos os funis): dica ao lado do nome. */
  const veTodos = (cargoId: string) => {
    const c = cargos.get(cargoId)
    return !c || c.acessoTotal || c.alcanceFunis !== 'proprios'
  }

  function mudar(usuarioId: string, incluir: boolean, nome: string) {
    alterar.mutate(
      { funilId: funil.id, usuarioId, incluir },
      {
        onSuccess: () => toast.success(incluir ? 'Pessoa adicionada' : 'Pessoa removida', { description: nome }),
        onError: (e) => toast.error(mensagemDeErro(e)),
      },
    )
  }

  const carregando = membros.isPending || vinculos.isPending

  return (
    <DialogContent
      titulo={`Pessoas em ${funil.nome}`}
      descricao="Cargos com “Só os funis em que está” veem só os funis em que a pessoa foi incluída."
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Select
            value={escolhido}
            onValueChange={(v) => {
              setEscolhido('')
              const m = fora.find((x) => x.usuario_id === v)
              if (m) mudar(m.usuario_id, true, m.nome)
            }}
            disabled={carregando || fora.length === 0}
          >
            <SelectTrigger aria-label="Adicionar pessoa" className="flex-1">
              <span className="flex items-center gap-2 text-texto-2">
                <UserPlus aria-hidden className="size-4" />
                <SelectValue placeholder={fora.length === 0 && !carregando ? 'Todos já estão no funil' : 'Adicionar pessoa'} />
              </span>
            </SelectTrigger>
            <SelectContent>
              {fora.map((m) => (
                <SelectItem key={m.usuario_id} value={m.usuario_id}>
                  {m.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {carregando ? (
          <p className="py-4 text-center text-[13px] text-texto-3">Carregando…</p>
        ) : lista.length === 0 ? (
          <p className="rounded-ui border border-dashed border-borda px-3 py-4 text-center text-[13px] text-texto-2">
            Ninguém neste funil.
          </p>
        ) : (
          <ul aria-label={`Pessoas em ${funil.nome}`} className="divide-y divide-borda rounded-ui border border-borda">
            {lista.map((m) => (
              <li key={m.usuario_id} className="flex min-h-12 items-center gap-3 px-3 py-2">
                <AvatarMembro membro={m} className="size-7" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium" title={m.nome}>
                    {m.nome}
                  </p>
                  <p className="truncate text-xs text-texto-3">
                    {cargos.get(m.cargo_id)?.nome ?? ''}
                    {veTodos(m.cargo_id) ? ' · vê todos os funis pelo cargo' : ''}
                  </p>
                </div>
                {mexeEm(m.usuario_id) ? (
                  <Button
                    variant="fantasma"
                    tamanho="icone-sm"
                    aria-label={`Remover ${m.nome}`}
                    title="Remover do funil"
                    onClick={() => mudar(m.usuario_id, false, m.nome)}
                  >
                    <X />
                  </Button>
                ) : (
                  <span className="text-xs text-texto-3">Você</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <DialogRodape>
        <Button variant="secundaria" onClick={aoFechar}>
          Fechar
        </Button>
      </DialogRodape>
    </DialogContent>
  )
}
