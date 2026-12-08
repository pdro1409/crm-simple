import { randomUUID } from 'node:crypto';
import type { Deps } from './deps.js';

export const BUCKET = 'midias';

/**
 * Lista fechada de mimes aceitos, com a extensão de cada um. É a mesma lista do
 * `allowed_mime_types` do bucket `midias` (migration). Fora dela, o arquivo vira
 * `application/octet-stream` com `.bin`; `image/svg+xml` e `text/html` nunca passam.
 */
export const MIMES_ACEITOS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/webm': 'webm',
  'audio/amr': 'amr',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'video/quicktime': 'mov',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/zip': 'zip',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/octet-stream': 'bin',
};

export const MIME_GENERICO = 'application/octet-stream';

/** `audio/ogg; codecs=opus` → `audio/ogg`. */
export function mimeBase(mime: string | null | undefined): string | null {
  const b = (mime ?? '').split(';')[0]!.trim().toLowerCase();
  return b || null;
}

/** Mime da lista fechada; qualquer outro (ou nenhum) vira application/octet-stream. */
export function mimeAceito(mime: string | null | undefined): string {
  const b = mimeBase(mime);
  return b && Object.hasOwn(MIMES_ACEITOS, b) ? b : MIME_GENERICO;
}

/** Extensão sempre a partir do mime (nunca do nome enviado). */
export function extensaoPara(mime: string | null | undefined): string {
  return MIMES_ACEITOS[mimeAceito(mime)]!;
}

export function caminhoMidia(contaId: string, conversaId: string, mime: string | null) {
  return `${contaId}/${conversaId}/${randomUUID()}.${extensaoPara(mime)}`;
}

export async function subirMidia(deps: Deps, caminho: string, dados: Buffer, mime: string | null): Promise<void> {
  const { error } = await deps.supabase.storage
    .from(BUCKET)
    .upload(caminho, dados, { contentType: mimeAceito(mime), upsert: false });
  if (error) throw new Error(`Falha no upload da mídia: ${error.message}`);
}

export async function baixarMidiaStorage(deps: Deps, caminho: string): Promise<Buffer> {
  const { data, error } = await deps.supabase.storage.from(BUCKET).download(caminho);
  if (error || !data) throw new Error(`Falha ao baixar a mídia: ${error?.message ?? 'vazia'}`);
  return Buffer.from(await data.arrayBuffer());
}

export async function removerMidia(deps: Deps, caminho: string): Promise<void> {
  await deps.supabase.storage.from(BUCKET).remove([caminho]);
}
