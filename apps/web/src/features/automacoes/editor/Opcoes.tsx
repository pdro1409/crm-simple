import { useId } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { OpcaoRadio, RadioGroup } from '@/components/ui/radio-group'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { REENTRADA_OPCOES } from '../catalogo'
import type { OpcoesSaida, Reentrada } from '../tipos'
import { saidaEfetiva } from '../saida'
import { SeletorTag } from './formularios'

export function OpcoesSheet({
  aberto,
  aoMudarAberto,
  reentrada,
  aoReentrada,
  saida,
  aoSaida,
  gatilhoEtapa,
}: {
  aberto: boolean
  aoMudarAberto: (v: boolean) => void
  reentrada: string
  aoReentrada: (r: Reentrada) => void
  saida: OpcoesSaida
  aoSaida: (s: OpcoesSaida) => void
  gatilhoEtapa: boolean
}) {
  const base = useId()
  const e = saidaEfetiva(saida)
  const marcar = (chave: 'etapaFinal' | 'saiuEtapaGatilho' | 'humanoRespondeu', v: boolean) => aoSaida({ ...saida, [chave]: v })

  return (
    <Sheet open={aberto} onOpenChange={aoMudarAberto}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-[420px]">
        <SheetHeader className="border-b border-borda px-5 py-4 pr-14">
          <SheetTitle className="text-base">Opções do fluxo</SheetTitle>
          <SheetDescription className="text-[13px] text-texto-2">Salvas no rascunho; valem depois de publicar.</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-5">
          <section className="flex flex-col gap-2.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-texto-3">Reentrada</h3>
            <RadioGroup value={reentrada} onValueChange={(v) => aoReentrada(v as Reentrada)} aria-label="Reentrada">
              {REENTRADA_OPCOES.map((o) => (
                <OpcaoRadio key={o.valor} valor={o.valor} id={`${base}-${o.valor}`} rotulo={o.rotulo} descricao={o.descricao} />
              ))}
            </RadioGroup>
          </section>

          <section className="flex flex-col gap-1">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-texto-3">Sai do fluxo quando</h3>
            <p className="mb-1.5 text-xs text-texto-2">Conferido antes de cada passo.</p>
            <Linha
              id={`${base}-final`}
              marcado={e.etapaFinal}
              aoMudar={(v) => marcar('etapaFinal', v)}
              rotulo="Lead ganho ou perdido"
              dica="Não vale quando o gatilho é entrar numa etapa de ganho ou perda."
            />
            {gatilhoEtapa ? (
              <Linha
                id={`${base}-saiu`}
                marcado={e.saiuEtapaGatilho}
                aoMudar={(v) => marcar('saiuEtapaGatilho', v)}
                rotulo="Saiu da etapa do gatilho"
                dica="Mover pelo próprio fluxo não conta."
              />
            ) : null}
            <Linha
              id={`${base}-humano`}
              marcado={e.humanoRespondeu}
              aoMudar={(v) => marcar('humanoRespondeu', v)}
              rotulo="Atendente respondeu"
              dica="Alguém da equipe mandou mensagem ao lead."
            />
            <div className="mt-2 flex flex-col gap-1.5">
              <label htmlFor={`${base}-tag`} className="text-[13px] font-medium leading-5">
                Recebeu a tag
              </label>
              <SeletorTag
                id={`${base}-tag`}
                valor={e.tagId ?? undefined}
                opcional="Nenhuma"
                aoMudar={(tagId) => {
                  const { tagId: _t, ...resto } = saida
                  aoSaida(tagId ? { ...resto, tagId } : resto)
                }}
              />
            </div>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Linha({
  id,
  marcado,
  aoMudar,
  rotulo,
  dica,
}: {
  id: string
  marcado: boolean
  aoMudar: (v: boolean) => void
  rotulo: string
  dica: string
}) {
  return (
    <div className="flex min-h-10 items-start gap-2.5 py-1.5">
      <Checkbox id={id} checked={marcado} onCheckedChange={(v) => aoMudar(v === true)} className="mt-0.5" />
      <label htmlFor={id} className="min-w-0 text-[13px] leading-5">
        {rotulo}
        <span className="block text-xs leading-4 text-texto-3">{dica}</span>
      </label>
    </div>
  )
}
