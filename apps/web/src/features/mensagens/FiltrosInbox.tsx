import { Search, X } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Conexao, Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { ROTULO_ABA, type Aba, type FiltrosInbox as Filtros } from './filtros'

const TODAS = '__todas__'

export function FiltrosInbox({
  filtros,
  aoMudar,
  conexoes,
  tags,
}: {
  filtros: Filtros
  aoMudar: (f: Filtros) => void
  conexoes: Pick<Conexao, 'id' | 'nome'>[]
  tags: Pick<Tag, 'id' | 'nome'>[]
}) {
  const classeSelect = 'h-8 rounded-full border-transparent bg-hover px-3 text-[13px] shadow-none hover:border-transparent'
  return (
    <div className="flex flex-col gap-2.5 px-3 pb-2.5 pt-1">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-texto-3" />
        <input
          type="search"
          value={filtros.busca}
          onChange={(e) => aoMudar({ ...filtros, busca: e.target.value })}
          placeholder="Nome, telefone, e-mail ou CPF"
          aria-label="Buscar por nome, telefone, e-mail ou CPF"
          className="h-9 w-full rounded-ui border border-transparent bg-hover pl-9 pr-9 text-[13px] placeholder:text-texto-3 focus-visible:border-primaria focus-visible:bg-superficie focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primaria/15 pointer-coarse:h-11 pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden"
        />
        {filtros.busca ? (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => aoMudar({ ...filtros, busca: '' })}
            className="absolute right-1 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-texto-3 hover:bg-selecionado hover:text-texto pointer-coarse:size-10"
          >
            <X className="size-4" />
          </button>
        ) : null}
      </div>
      <Tabs value={filtros.aba} onValueChange={(v) => aoMudar({ ...filtros, aba: v as Aba })}>
        <TabsList className="w-full">
          {(Object.keys(ROTULO_ABA) as Aba[]).map((a) => (
            <TabsTrigger key={a} value={a} className="whitespace-nowrap px-1.5">
              {ROTULO_ABA[a]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="grid grid-cols-2 gap-2">
        <Select
          value={filtros.conexaoId ?? TODAS}
          onValueChange={(v) => aoMudar({ ...filtros, conexaoId: v === TODAS ? null : v })}
        >
          <SelectTrigger
            className={cn(classeSelect, filtros.conexaoId && 'bg-primaria-suave text-primaria-texto')}
            aria-label="Filtrar por conexão"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS}>Todas as conexões</SelectItem>
            {conexoes.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filtros.tagId ?? TODAS} onValueChange={(v) => aoMudar({ ...filtros, tagId: v === TODAS ? null : v })}>
          <SelectTrigger
            className={cn(classeSelect, filtros.tagId && 'bg-primaria-suave text-primaria-texto')}
            aria-label="Filtrar por tag"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS}>Todas as tags</SelectItem>
            {tags.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
