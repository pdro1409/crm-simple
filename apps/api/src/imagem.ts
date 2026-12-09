import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { invalido } from './erros.js';
import { comVagaDeConversao, LIMITE_PIXELS_FIGURINHA, limitePixels } from './figurinha.js';

/** Lado da foto do atendente e da foto do lead (WebP quadrado). */
export const LADO_FOTO = 256;
/** Upload aceito para a foto do atendente. */
export const LIMITE_UPLOAD_FOTO = 5 * 1024 * 1024;
export const MIMES_FOTO_UPLOAD = new Set(['image/png', 'image/jpeg', 'image/webp']);
/** Mesmo teto de pixels da figurinha: decodificar mais que isso custa memória demais no dyno. */
export const LIMITE_PIXELS_FOTO = LIMITE_PIXELS_FIGURINHA;
const FORMATOS_ENTRADA = new Set(['png', 'jpeg', 'webp']);
const QUALIDADE_WEBP = 82;

/** Recorte em pixels da imagem como o navegador a mostra (já girada pela orientação EXIF). */
export interface Recorte {
  x: number;
  y: number;
  largura: number;
  altura: number;
}

const imagemInvalida = () => invalido('formato_invalido', 'Não foi possível ler a imagem. Use PNG, JPG ou WebP.');
const imagemGrandeDemais = () =>
  invalido('imagem_grande', 'A imagem tem resolução grande demais (máximo de 8 megapixels). Use uma imagem menor.');
const recorteInvalido = () => invalido('recorte_invalido', 'O recorte está fora da imagem.');

/** Largura e altura depois de aplicar a orientação EXIF (5 a 8 trocam os lados). */
function ladosOrientados(meta: sharp.Metadata): { largura: number; altura: number } {
  const largura = meta.width ?? 0;
  const altura = meta.height ?? 0;
  return (meta.orientation ?? 1) >= 5 ? { largura: altura, altura: largura } : { largura, altura };
}

async function lerMetadados(entrada: Buffer): Promise<sharp.Metadata> {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(entrada).metadata();
  } catch {
    throw imagemInvalida();
  }
  if (!meta.format || !FORMATOS_ENTRADA.has(meta.format)) throw imagemInvalida();
  if ((meta.width ?? 0) * (meta.height ?? 0) > LIMITE_PIXELS_FOTO) throw imagemGrandeDemais();
  return meta;
}

/**
 * Confere o recorte contra a imagem orientada. Arredonda (o navegador manda frações) e tolera 1 px de sobra
 * na borda, que é cortado. Recorte vazio ou fora da imagem: 422 `recorte_invalido`.
 */
export function ajustarRecorte(r: Recorte, lados: { largura: number; altura: number }): Recorte {
  const valores = [r.x, r.y, r.largura, r.altura];
  if (!valores.every(Number.isFinite)) throw recorteInvalido();
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  let largura = Math.round(r.largura);
  let altura = Math.round(r.altura);
  if (x < 0 || y < 0 || largura < 1 || altura < 1) throw recorteInvalido();
  if (x + largura > lados.largura + 1 || y + altura > lados.altura + 1) throw recorteInvalido();
  largura = Math.min(largura, lados.largura - x);
  altura = Math.min(altura, lados.altura - y);
  if (largura < 1 || altura < 1) throw recorteInvalido();
  return { x, y, largura, altura };
}

/**
 * Foto do atendente: corta a área escolhida na tela (coordenadas da imagem já orientada) e gera WebP 256×256.
 * PNG, JPG ou WebP (o primeiro quadro, se animada), até 8 megapixels. Mesma vaga de conversão da figurinha.
 */
export async function recortarFotoMembro(entrada: Buffer, recorte: Recorte): Promise<Buffer> {
  const meta = await lerMetadados(entrada);
  const area = ajustarRecorte(recorte, ladosOrientados(meta));
  return comVagaDeConversao(async () => {
    try {
      return await sharp(entrada, { animated: false, limitInputPixels: LIMITE_PIXELS_FOTO })
        .autoOrient()
        .extract({ left: area.x, top: area.y, width: area.largura, height: area.altura })
        .resize(LADO_FOTO, LADO_FOTO, { fit: 'cover' })
        .webp({ quality: QUALIDADE_WEBP, effort: 4 })
        .toBuffer();
    } catch (e) {
      throw limitePixels(e) ? imagemGrandeDemais() : imagemInvalida();
    }
  });
}

/**
 * Foto do lead (baixada do CDN do WhatsApp): quadrado central reduzido para 256 px em WebP. Imagem inválida ou
 * grande demais vira erro (o chamador trata como falha permanente).
 */
export async function reduzirFotoLead(entrada: Buffer): Promise<Buffer> {
  await lerMetadados(entrada);
  return comVagaDeConversao(async () => {
    try {
      return await sharp(entrada, { animated: false, limitInputPixels: LIMITE_PIXELS_FOTO })
        .autoOrient()
        .resize(LADO_FOTO, LADO_FOTO, { fit: 'cover' })
        .webp({ quality: QUALIDADE_WEBP, effort: 4 })
        .toBuffer();
    } catch (e) {
      throw limitePixels(e) ? imagemGrandeDemais() : imagemInvalida();
    }
  });
}

/** 12 primeiros dígitos hex do sha256: vai no nome do arquivo para a URL mudar quando a foto muda. */
export function versaoArquivo(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 12);
}

/** `{conta}/avatares/{usuario}-{versao}.webp` (formato conferido também por check em membros.foto_path). */
export function caminhoFotoMembro(contaId: string, usuarioId: string, versao: string): string {
  return `${contaId}/avatares/${usuarioId}-${versao}.webp`;
}
