import type { Deps } from './deps.js';
import { talvez } from './db/cliente.js';
import type { Enum } from './db/cliente.js';
import { naoEncontrado } from './erros.js';

/**
 * Texto que vai ao WhatsApp para uma mensagem assinada: `*{nome}:*` e, se houver texto, `\n{texto}`.
 * Precisa bater com `public.texto_assinado` (SQL), que concilia o eco da Evolution.
 */
export function aplicarAssinatura(assinatura: string | null, texto: string | null): string | null {
  if (!assinatura) return texto;
  const prefixo = `*${assinatura}:*`;
  return texto ? `${prefixo}\n${texto}` : prefixo;
}

/** Áudio não leva assinatura (não há legenda). */
export function tipoAssinavel(tipo: Enum<'mensagem_tipo'>): boolean {
  return tipo === 'texto' || tipo === 'imagem' || tipo === 'video' || tipo === 'documento';
}

export interface PerfilAssinatura {
  nome: string;
  nomeAssinatura: string | null;
  /** Regra da conta: ligada, toda mensagem digitada pelo atendente sai assinada. */
  assinaturaPadrao: boolean;
}

/**
 * Nome e assinatura do membro, mais a regra de assinatura da conta. 404 se não é membro da conta.
 * Não lê `foto_path`: o envio passa por aqui e não pode depender de coluna nova (a API pode subir antes da migration).
 */
export async function perfilAssinatura(deps: Deps, contaId: string, usuarioId: string): Promise<PerfilAssinatura> {
  const linha = talvez(
    await deps.supabase
      .from('membros')
      .select('nome, nome_assinatura, conta:contas!inner(assinatura_padrao)')
      .eq('conta_id', contaId)
      .eq('usuario_id', usuarioId)
      .maybeSingle(),
  );
  if (!linha) throw naoEncontrado('Membro não encontrado.');
  return {
    nome: linha.nome,
    nomeAssinatura: linha.nome_assinatura,
    assinaturaPadrao: linha.conta.assinatura_padrao,
  };
}

/** Nome que aparece na assinatura: `nome_assinatura`, ou o nome do membro. */
export function nomeNaAssinatura(p: Pick<PerfilAssinatura, 'nome' | 'nomeAssinatura'>): string {
  const limpar = (nome: string | null | undefined) => (nome ?? '').replace(/[*\r\n]/g, '').trim();
  return limpar(p.nomeAssinatura) || limpar(p.nome);
}

/**
 * Assinatura de uma mensagem digitada por um atendente (envio, citação, agendada): a regra é a da conta
 * (`contas.assinatura_padrao`), sem escolha por envio. Ligada, texto e legenda saem assinados; desligada, nada.
 * Áudio e figurinha nunca assinam; automação e resposta fora do horário não passam por aqui.
 * Devolve o nome a gravar em `mensagens.assinatura`, ou null.
 */
export async function resolverAssinatura(
  deps: Deps,
  contaId: string,
  usuarioId: string,
  tipo: Enum<'mensagem_tipo'>,
): Promise<string | null> {
  if (!tipoAssinavel(tipo)) return null;
  const perfil = await perfilAssinatura(deps, contaId, usuarioId);
  if (!perfil.assinaturaPadrao) return null;
  return nomeNaAssinatura(perfil) || null;
}
