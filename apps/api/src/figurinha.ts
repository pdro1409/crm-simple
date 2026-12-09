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

/** Teto de pixels da imagem de entrada (decodificar mais que isso custa memória demais no dyno). */
export const LIMITE_PIXELS_FIGURINHA = 8_000_000;
/** Conversões simultâneas por processo; as demais esperam a vez. */
export const CONVERSOES_SIMULTANEAS = 2;

// Uma thread do libvips por conversão e sem cache de operações: a memória fica previsível no dyno.
sharp.concurrency(1);
sharp.cache(false);

const imagemInvalida = () => invalido('formato_invalido', 'Não foi possível ler a imagem. Use PNG, JPG ou WebP.');
const imagemGrandeDemais = () =>
  invalido('imagem_grande', 'A imagem tem resolução grande demais (máximo de 8 megapixels). Use uma imagem menor.');

/** Semáforo simples: no máximo `limite` tarefas ao mesmo tempo; as outras esperam em fila (ordem de chegada). */
export function criarSemaforo(limite: number) {
  let ativas = 0;
  const fila: (() => void)[] = [];
  return async function comVaga<T>(tarefa: () => Promise<T>): Promise<T> {
    if (ativas < limite) ativas += 1;
    else await new Promise<void>((liberar) => fila.push(liberar));
    try {
      return await tarefa();
    } finally {
      // A vaga passa direto para o próximo da fila; sem fila, é devolvida.
      const proximo = fila.shift();
      if (proximo) proximo();
      else ativas -= 1;
    }
  };
}

/**
 * Vaga de conversão com sharp, compartilhada por todo o processo (figurinha, foto do atendente e foto do lead):
 * no máximo CONVERSOES_SIMULTANEAS ao mesmo tempo.
 */
export const comVagaDeConversao = criarSemaforo(CONVERSOES_SIMULTANEAS);

export const limitePixels = (e: unknown) => e instanceof Error && /pixel limit/i.test(e.message);

/**
 * Converte PNG, JPG ou WebP (o primeiro quadro, se animado) em figurinha do WhatsApp: WebP 512×512, imagem contida
 * no quadrado com fundo transparente, até 100 KB (a qualidade cai até caber). GIF não entra: figurinha animada não
 * é criada pelo CRM. Imagem acima de 8 megapixels é recusada antes de decodificar. A imagem é decodificada e
 * redimensionada uma vez (para pixels crus); só o encode WebP se repete a cada qualidade.
 */
export async function converterFigurinha(entrada: Buffer): Promise<Buffer> {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(entrada).metadata();
  } catch {
    throw imagemInvalida();
  }
  if (!meta.format || !FORMATOS_ENTRADA.has(meta.format)) throw imagemInvalida();
  if ((meta.width ?? 0) * (meta.height ?? 0) > LIMITE_PIXELS_FIGURINHA) throw imagemGrandeDemais();

  return comVagaDeConversao(async () => {
    let cru: { data: Buffer; info: sharp.OutputInfo };
    try {
      cru = await sharp(entrada, { animated: false, limitInputPixels: LIMITE_PIXELS_FIGURINHA })
        .rotate()
        .resize(LADO_FIGURINHA, LADO_FIGURINHA, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    } catch (e) {
      throw limitePixels(e) ? imagemGrandeDemais() : imagemInvalida();
    }
    const raw = { width: cru.info.width, height: cru.info.height, channels: 4 as const }; // ensureAlpha: sempre RGBA
    try {
      for (const quality of QUALIDADES) {
        const saida = await sharp(cru.data, { raw }).webp({ quality, alphaQuality: Math.max(quality, 50), effort: 4 }).toBuffer();
        if (saida.length <= LIMITE_FIGURINHA_BYTES) return saida;
      }
    } catch {
      throw imagemInvalida();
    }
    throw invalido('figurinha_grande', 'Não foi possível reduzir a figurinha para menos de 100 KB. Tente uma imagem mais simples.');
  });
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
