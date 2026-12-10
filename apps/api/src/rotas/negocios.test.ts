import { describe, expect, it } from 'vitest';
import { esquemaValor, nomeDoArquivo, sanearNome } from './negocios.js';

describe('sanearNome', () => {
  it('troca barras, tira controle, limita a 200 e usa o padrão quando vazio', () => {
    expect(sanearNome('pasta/sub\\a.pdf')).toBe('pasta_sub_a.pdf');
    expect(sanearNome('a\u0000b\nc.txt')).toBe('abc.txt');
    expect(sanearNome('x'.repeat(250))).toHaveLength(200);
    expect(sanearNome('   ', 'imagem.jpg')).toBe('imagem.jpg');
  });
});

describe('nomeDoArquivo (extensão segue o mime guardado)', () => {
  const PDF = 'application/pdf';
  it('troca a extensão que não bate', () => {
    expect(nomeDoArquivo('contrato.html', PDF)).toBe('contrato.pdf');
    expect(nomeDoArquivo('foto.exe', 'image/png')).toBe('foto.png');
  });
  it('acrescenta quando não há extensão', () => {
    expect(nomeDoArquivo('foto', 'image/png')).toBe('foto.png');
    expect(nomeDoArquivo('Proposta 1.5', PDF)).toBe('Proposta 1.5.pdf');
    expect(nomeDoArquivo('contrato.final', PDF)).toBe('contrato.final.pdf');
  });
  it('mantém a extensão certa (com variações aceitas)', () => {
    expect(nomeDoArquivo('Proposta.PDF', PDF)).toBe('Proposta.PDF');
    expect(nomeDoArquivo('foto.jpeg', 'image/jpeg')).toBe('foto.jpeg');
    expect(nomeDoArquivo('foto.jpg', 'image/jpeg')).toBe('foto.jpg');
    expect(nomeDoArquivo('planilha.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe(
      'planilha.xlsx',
    );
  });
  it('renomear: o nome novo ganha a extensão do arquivo guardado', () => {
    expect(nomeDoArquivo('  Contrato final ', PDF)).toBe('Contrato final.pdf');
    expect(nomeDoArquivo('Contrato final.pdf', PDF)).toBe('Contrato final.pdf');
    expect(nomeDoArquivo('nota.pdf', 'text/plain')).toBe('nota.txt');
  });
  it('saneia, usa o padrão e respeita 200 caracteres', () => {
    expect(nomeDoArquivo('pasta/a.html', PDF)).toBe('pasta_a.pdf');
    expect(nomeDoArquivo('', PDF, 'documento.pdf')).toBe('documento.pdf');
    expect(nomeDoArquivo('.html', PDF, 'documento.pdf')).toBe('documento.pdf');
    const longo = nomeDoArquivo(`${'x'.repeat(250)}.html`, PDF);
    expect(longo).toHaveLength(200);
    expect(longo.endsWith('.pdf')).toBe(true);
  });
});

describe('esquemaValor (até 2 casas)', () => {
  it('aceita valores grandes com 2 casas', () => {
    expect(esquemaValor.safeParse(10000000123.03).success).toBe(true);
    expect(esquemaValor.safeParse(999_999_999_999.99).success).toBe(true);
    expect(esquemaValor.safeParse(19.99).success).toBe(true);
    expect(esquemaValor.safeParse(0.07).success).toBe(true);
    expect(esquemaValor.safeParse(null).success).toBe(true);
  });
  it('recusa mais de 2 casas, negativo e acima do máximo', () => {
    expect(esquemaValor.safeParse(12.345).success).toBe(false);
    expect(esquemaValor.safeParse(1.005).success).toBe(false);
    expect(esquemaValor.safeParse(-1).success).toBe(false);
    expect(esquemaValor.safeParse(1_000_000_000_000).success).toBe(false);
  });
});
