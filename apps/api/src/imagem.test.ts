import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ErroApi } from './erros.js';
import { ajustarRecorte, caminhoFotoMembro, recortarFotoMembro, reduzirFotoLead, versaoArquivo } from './imagem.js';

const lados = { largura: 200, altura: 100 };

function codigo(f: () => unknown): string | null {
  try {
    f();
    return null;
  } catch (e) {
    return e instanceof ErroApi ? e.codigo : 'outro';
  }
}

describe('ajustarRecorte', () => {
  it('arredonda as frações do navegador e tolera 1 px de sobra na borda', () => {
    expect(ajustarRecorte({ x: 10.4, y: 0.6, largura: 99.4, altura: 99.6 }, lados)).toEqual({ x: 10, y: 1, largura: 99, altura: 99 });
    expect(ajustarRecorte({ x: 100, y: 0, largura: 101, altura: 100 }, lados)).toEqual({ x: 100, y: 0, largura: 100, altura: 100 });
  });
  it('recusa recorte vazio, negativo, fora da imagem ou não numérico (422 recorte_invalido)', () => {
    for (const r of [
      { x: 0, y: 0, largura: 0, altura: 10 },
      { x: -1, y: 0, largura: 10, altura: 10 },
      { x: 150, y: 0, largura: 100, altura: 100 },
      { x: 0, y: 0, largura: Number.NaN, altura: 10 },
    ]) {
      expect(codigo(() => ajustarRecorte(r, lados))).toBe('recorte_invalido');
    }
  });
});

describe('recortarFotoMembro', () => {
  it('corta a área e gera WebP 256×256; respeita a orientação EXIF', async () => {
    // 300×100 metade vermelha (esquerda) e metade azul (direita).
    const base = await sharp({ create: { width: 300, height: 100, channels: 3, background: '#ff0000' } })
      .composite([{ input: { create: { width: 150, height: 100, channels: 3, background: '#0000ff' } }, left: 150, top: 0 }])
      .png()
      .toBuffer();
    const saida = await recortarFotoMembro(base, { x: 160, y: 0, largura: 100, altura: 100 });
    const meta = await sharp(saida).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 256, height: 256 });
    const { dominant } = await sharp(saida).stats();
    expect(dominant.b).toBeGreaterThan(200);
    expect(dominant.r).toBeLessThan(60);

    // Girada 90° pelo EXIF: 100×300 depois de orientada; recorte que só cabe na imagem orientada.
    const girada = await sharp(base).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const r = await recortarFotoMembro(girada, { x: 0, y: 200, largura: 100, altura: 100 });
    expect((await sharp(r).metadata()).width).toBe(256);
  });
  it('arquivo que não é imagem: formato_invalido', async () => {
    await expect(recortarFotoMembro(Buffer.from('nada'), { x: 0, y: 0, largura: 1, altura: 1 })).rejects.toMatchObject({
      codigo: 'formato_invalido',
    });
  });
});

describe('foto do lead e nomes', () => {
  it('reduz para WebP 256×256 (quadrado central)', async () => {
    const jpg = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#33aa55' } }).jpeg().toBuffer();
    expect(await sharp(await reduzirFotoLead(jpg)).metadata()).toMatchObject({ format: 'webp', width: 256, height: 256 });
  });
  it('versão de 12 dígitos hex e caminho por conta', () => {
    const v = versaoArquivo(Buffer.from('a'));
    expect(v).toMatch(/^[0-9a-f]{12}$/);
    expect(versaoArquivo(Buffer.from('b'))).not.toBe(v);
    expect(caminhoFotoMembro('c', 'u', v)).toBe(`c/avatares/u-${v}.webp`);
  });
});
