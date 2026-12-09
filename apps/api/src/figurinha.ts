import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { invalido } from './erros.js';

/** Limite do WhatsApp para figurinha estática. */
export const LIMITE_FIGURINHA_BYTES = 100 * 1024;
/** Upload aceito para "Criar figurinha". */
export const LIMITE_UPLOAD_FIGURINHA = 5 * 1024 * 1024;
export const LADO_FIGURINHA = 512;
export const MIMES_FIGURINHA = new Set(['image/png', 'image/jpeg', 'image/webp']);
const FORMATOS_ENTRADA = new Set(['png', 'jpeg', 'webp']);
/** Qualidades tentadas, da melhor para a pior, até caber em 100 KB. */
const QUALIDADES = [90, 80, 70, 60, 50, 40, 30, 20, 10, 5];

const imagemInvalida = () => invalido('formato_invalido', 'Não foi possível ler a imagem. Use PNG, JPG ou WebP.');

/**
 * Converte PNG, JPG ou WebP (o primeiro quadro, se animado) em figurinha do WhatsApp: WebP 512×512, imagem contida
 * no quadrado com fundo transparente, até 100 KB (a qualidade cai até caber). GIF não entra: figurinha animada não
 * é criada pelo CRM.
 */
export async function converterFigurinha(entrada: Buffer): Promise<Buffer> {
  let formato: string | undefined;
  try {
    formato = (await sharp(entrada).metadata()).format;
  } catch {
    throw imagemInvalida();
  }
  if (!formato || !FORMATOS_ENTRADA.has(formato)) throw imagemInvalida();

  let base: sharp.Sharp;
  try {
    base = sharp(entrada, { animated: false, limitInputPixels: 40_000_000 })
      .rotate()
      .resize(LADO_FIGURINHA, LADO_FIGURINHA, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .ensureAlpha();
    for (const quality of QUALIDADES) {
      const saida = await base.clone().webp({ quality, alphaQuality: Math.max(quality, 50), effort: 4 }).toBuffer();
      if (saida.length <= LIMITE_FIGURINHA_BYTES) return saida;
    }
  } catch {
    throw imagemInvalida();
  }
  throw invalido('figurinha_grande', 'Não foi possível reduzir a figurinha para menos de 100 KB. Tente uma imagem mais simples.');
}

export function hashFigurinha(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** WebP animado: cabeçalho VP8X com o bit de animação (RIFF....WEBPVP8X, flags no byte 20). */
export function webpAnimado(bytes: Buffer): boolean {
  if (bytes.length < 21) return false;
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 16) !== 'WEBPVP8X') return false;
  return (bytes[20]! & 0x02) !== 0;
}

/** Caminho da favorita: um arquivo por figurinha (conteúdo), fora das pastas de conversa. */
export function caminhoFavorita(contaId: string, hash: string): string {
  return `${contaId}/figurinhas/${hash}.webp`;
}
