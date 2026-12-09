import type { Referencias } from './resumo'
import type { OpcoesSaida } from './tipos'

/** Valores efetivos das condições de saída (o rascunho guarda só o que mudou do padrão). */
export function saidaEfetiva(s: OpcoesSaida) {
  return {
    etapaFinal: s.etapaFinal ?? true,
    saiuEtapaGatilho: s.saiuEtapaGatilho ?? true,
    humanoRespondeu: s.humanoRespondeu ?? false,
    tagId: s.tagId || null,
  }
}

/** Condições de saída ligadas, em texto curto (resumo do fluxo). */
export function textosSaida(s: OpcoesSaida, gatilhoEtapa: boolean, refs: Referencias): string[] {
  const e = saidaEfetiva(s)
  const r: string[] = []
  if (e.etapaFinal) r.push('Lead ganho ou perdido')
  if (gatilhoEtapa && e.saiuEtapaGatilho) r.push('Saiu da etapa do gatilho')
  if (e.humanoRespondeu) r.push('Atendente respondeu')
  if (e.tagId) r.push(`Recebeu a tag ${refs.tags.get(e.tagId)?.nome ?? '(excluída)'}`)
  return r
}

