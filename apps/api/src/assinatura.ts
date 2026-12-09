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
  assinaturaPadrao: boolean;
}

/** Nome e assinatura do membro, mais o padrão da conta. 404 se não é membro da conta. */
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
  return { nome: linha.nome, nomeAssinatura: linha.nome_assinatura, assinaturaPadrao: linha.conta.assinatura_padrao };
}

/** Nome que aparece na assinatura: `nome_assinatura`, ou o nome do membro. */
export function nomeNaAssinatura(p: Pick<PerfilAssinatura, 'nome' | 'nomeAssinatura'>): string {
  const limpar = (nome: string | null | undefined) => (nome ?? '').replace(/[*\r\n]/g, '').trim();
  return limpar(p.nomeAssinatura) || limpar(p.nome);
}

/**
 * Assinatura de um envio: `assinar` do pedido ou, ausente, o padrão da conta. Áudio nunca assina.
 * Devolve o nome a gravar em `mensagens.assinatura`, ou null.
 */
export async function resolverAssinatura(
  deps: Deps,
  contaId: string,
  usuarioId: string,
  tipo: Enum<'mensagem_tipo'>,
  assinar: boolean | undefined,
): Promise<string | null> {
  if (!tipoAssinavel(tipo) || assinar === false) return null;
  const perfil = await perfilAssinatura(deps, contaId, usuarioId);
  if (!(assinar ?? perfil.assinaturaPadrao)) return null;
  return nomeNaAssinatura(perfil) || null;
}
