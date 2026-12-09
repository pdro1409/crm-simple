import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { converterFigurinha, criarSemaforo, LIMITE_FIGURINHA_BYTES, webpAnimado } from './figurinha.js';

/** Imagem grande com ruído (difícil de comprimir). */
async function ruido(largura: number, altura: number, formato: 'png' | 'jpeg' = 'png'): Promise<Buffer> {
  const pixels = Buffer.alloc(largura * altura * 3);
  let x = 12345;
  for (let i = 0; i < pixels.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    pixels[i] = x & 0xff;
  }
  return sharp(pixels, { raw: { width: largura, height: altura, channels: 3 } })[formato]().toBuffer();
}

describe('converterFigurinha', () => {
  it('imagem grande vira WebP 512×512 com alfa e abaixo de 100 KB', async () => {
    const saida = await converterFigurinha(await ruido(2000, 1200));
    expect(saida.length).toBeLessThanOrEqual(LIMITE_FIGURINHA_BYTES);
    const meta = await sharp(saida).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 512, height: 512, hasAlpha: true });
    // Contida: as faixas acima e abaixo (imagem mais larga que alta) ficam transparentes.
    const { data } = await sharp(saida).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(data[3]).toBe(0);
  });

  it('JPG pequeno também é aceito', async () => {
    const saida = await converterFigurinha(await ruido(100, 100, 'jpeg'));
    expect((await sharp(saida).metadata()).width).toBe(512);
  });

  it('GIF e lixo são recusados com 422', async () => {
    const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).gif().toBuffer();
    await expect(converterFigurinha(gif)).rejects.toMatchObject({ status: 422, codigo: 'formato_invalido' });
    await expect(converterFigurinha(Buffer.from('não é imagem'))).rejects.toMatchObject({ status: 422 });
  });

  it('imagem acima de 8 megapixels → 422 com mensagem clara', async () => {
    // 3000×3000 = 9 MP, cor sólida (o PNG é pequeno; o limite é de pixels, não de bytes).
    const png = await sharp({ create: { width: 3000, height: 3000, channels: 3, background: '#336699' } }).png().toBuffer();
    await expect(converterFigurinha(png)).rejects.toMatchObject({
      status: 422,
      codigo: 'imagem_grande',
      message: 'A imagem tem resolução grande demais (máximo de 8 megapixels). Use uma imagem menor.',
    });
    // No limite ainda passa.
    const noLimite = await sharp({ create: { width: 4000, height: 2000, channels: 3, background: '#336699' } }).png().toBuffer();
    expect((await sharp(await converterFigurinha(noLimite)).metadata()).width).toBe(512);
  });

  it('semáforo: no máximo 2 tarefas ao mesmo tempo, as outras esperam e todas terminam', async () => {
    const comVaga = criarSemaforo(2);
    let ativas = 0;
    let pico = 0;
    const tarefa = (i: number) =>
      comVaga(async () => {
        ativas += 1;
        pico = Math.max(pico, ativas);
        await new Promise((r) => setTimeout(r, 5));
        ativas -= 1;
        if (i === 2) throw new Error('falha');
        return i;
      });
    const r = await Promise.allSettled([0, 1, 2, 3, 4, 5].map(tarefa));
    expect(pico).toBe(2);
    expect(r.map((x) => x.status)).toEqual(['fulfilled', 'fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
    // Falha devolve a vaga: o semáforo continua servindo.
    expect(await comVaga(async () => 'ok')).toBe('ok');
  });

  it('webpAnimado lê o bit de animação do VP8X', async () => {
    expect(webpAnimado(await converterFigurinha(await ruido(50, 50)))).toBe(false);
    const cabecalho = Buffer.alloc(30);
    cabecalho.write('RIFF', 0, 'ascii');
    cabecalho.write('WEBPVP8X', 8, 'ascii');
    cabecalho[20] = 0x02;
    expect(webpAnimado(cabecalho)).toBe(true);
  });
});
