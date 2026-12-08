import type { Deps } from '../deps.js';
import { ok } from '../db/cliente.js';
import { BUCKET } from '../midia.js';
import { caminhoMidiaAutomacaoValido, type ErroGrafo, type Referencias } from './grafo.js';

/**
 * Confere, na publicação, que etapas, tags, membros, conexões e mídias referenciados no grafo
 * existem na conta. Devolve um erro por nó afetado.
 */
export async function conferirReferencias(deps: Deps, contaId: string, refs: Referencias): Promise<ErroGrafo[]> {
  const erros: ErroGrafo[] = [];
  const faltando = (mapa: Map<string, string[]>, existentes: Set<string>, mensagem: string) => {
    for (const [id, nos] of mapa) {
      if (existentes.has(id)) continue;
      for (const noId of nos) erros.push(noId === 'saida' ? { mensagem: `Condições de saída: ${mensagem}` } : { noId, mensagem });
    }
  };

  const etapas = [...refs.etapas.keys()];
  if (etapas.length > 0) {
    const linhas = ok(await deps.supabase.from('etapas').select('id').eq('conta_id', contaId).in('id', etapas));
    faltando(refs.etapas, new Set(linhas.map((l) => l.id)), 'A etapa escolhida não existe mais.');
  }
  const tags = [...refs.tags.keys()];
  if (tags.length > 0) {
    const linhas = ok(await deps.supabase.from('tags').select('id').eq('conta_id', contaId).in('id', tags));
    faltando(refs.tags, new Set(linhas.map((l) => l.id)), 'A tag escolhida não existe mais.');
  }
  const membros = [...refs.membros.keys()];
  if (membros.length > 0) {
    const linhas = ok(
      await deps.supabase.from('membros').select('usuario_id').eq('conta_id', contaId).in('usuario_id', membros),
    );
    faltando(refs.membros, new Set(linhas.map((l) => l.usuario_id)), 'Uma pessoa escolhida não é mais membro da conta.');
  }
  const conexoes = [...refs.conexoes.keys()];
  if (conexoes.length > 0) {
    const linhas = ok(await deps.supabase.from('conexoes').select('id').eq('conta_id', contaId).in('id', conexoes));
    faltando(refs.conexoes, new Set(linhas.map((l) => l.id)), 'A conexão escolhida não existe mais.');
  }
  for (const [caminho, nos] of refs.midias) {
    let valido = caminhoMidiaAutomacaoValido(contaId, caminho);
    if (valido) {
      const { data, error } = await deps.supabase.storage.from(BUCKET).exists(caminho);
      if (error && !data) valido = false;
      else valido = !!data;
    }
    if (!valido) for (const noId of nos) erros.push({ noId, mensagem: 'O arquivo da mensagem não foi encontrado. Envie de novo.' });
  }
  return erros;
}
