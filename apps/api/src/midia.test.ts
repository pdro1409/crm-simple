import { describe, expect, it } from 'vitest';
import { caminhoMidia, extensaoPara, mimeAceito } from './midia.js';

describe('lista fechada de mimes', () => {
  it('aceita os mimes da lista, sem parâmetros e sem diferenciar maiúsculas', () => {
    expect(mimeAceito('audio/ogg; codecs=opus')).toBe('audio/ogg');
    expect(mimeAceito('IMAGE/PNG')).toBe('image/png');
    expect(mimeAceito('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  });

  it('svg, html e desconhecidos viram application/octet-stream com .bin', () => {
    for (const m of ['image/svg+xml', 'text/html', 'application/x-msdownload', 'video/webm', '', null, 'toString', '__proto__']) {
      expect(mimeAceito(m)).toBe('application/octet-stream');
      expect(extensaoPara(m)).toBe('bin');
    }
  });

  it('a extensão vem do mime', () => {
    expect(extensaoPara('image/jpeg')).toBe('jpg');
    expect(extensaoPara('video/quicktime')).toBe('mov');
    expect(extensaoPara('application/msword')).toBe('doc');
    expect(caminhoMidia('c', 'v', 'text/html')).toMatch(/^c\/v\/[0-9a-f-]{36}\.bin$/);
    expect(caminhoMidia('c', 'v', 'application/pdf')).toMatch(/\.pdf$/);
  });
});
