import { describe, expect, it } from 'vitest';
import { lerSugestoes, limparTextoIa, limparTranscricao, linhaDaMensagem, preservouVariaveis, promptCopiloto, promptMelhorar } from './textos.js';

describe('limparTextoIa', () => {
  it('tira cercas de código, aspas em volta e prefixo de apresentação', () => {
    expect(limparTextoIa('```\nOlá, tudo bem?\n```', 100)).toBe('Olá, tudo bem?');
    expect(limparTextoIa('"Olá, tudo bem?"', 100)).toBe('Olá, tudo bem?');
    expect(limparTextoIa('Aqui está a versão melhorada:\nOlá!', 100)).toBe('Olá!');
  });

  it('mantém aspas internas e troca Markdown pela formatação do WhatsApp', () => {
    expect(limparTextoIa('O "plano" é **ótimo** e __rápido__', 100)).toBe('O "plano" é *ótimo* e _rápido_');
    expect(limparTextoIa('*negrito* e _itálico_ e ~tachado~', 100)).toBe('*negrito* e _itálico_ e ~tachado~');
  });

  it('remove controles e marcas de direção, mantém quebras e o ZWJ dos emojis', () => {
    expect(limparTextoIa('a\u0000b\u202Ec\u200Bd\n\n\n\ne \u{1F469}\u200D\u{1F4BB}', 100)).toBe('abcd\n\ne \u{1F469}\u200D\u{1F4BB}');
  });

  it('prefixo de apresentação só sai numa linha sozinha seguida de quebra', () => {
    expect(limparTextoIa('Segue a mensagem:\nOlá!', 100)).toBe('Olá!');
    // Frase do próprio texto, na mesma linha: fica.
    expect(limparTextoIa('Segue o orçamento: R$ 1.200,00', 100)).toBe('Segue o orçamento: R$ 1.200,00');
    expect(limparTextoIa('Aqui está o link: https://example.test', 100)).toBe('Aqui está o link: https://example.test');
  });

  it('original que começa com "Segue …:" mantém a primeira linha', () => {
    const original = 'segue o orçamento:\nR$ 1.200,00 em 3x';
    expect(limparTextoIa('Segue o orçamento:\nR$ 1.200,00 em 3x sem juros.', 200, original)).toBe(
      'Segue o orçamento:\nR$ 1.200,00 em 3x sem juros.',
    );
    // Pontuação colada na primeira palavra do original ("Segue:", "Aqui está:") não engana a comparação.
    expect(limparTextoIa('Segue:\nitem', 100, 'Segue:\nitem')).toBe('Segue:\nitem');
    expect(limparTextoIa('Aqui está:\nitem', 100, 'Aqui está:\nitem')).toBe('Aqui está:\nitem');
    // Original com outra palavra: a linha de apresentação do modelo sai.
    expect(limparTextoIa('Segue a versão formal:\nBom dia!', 200, 'bom dia')).toBe('Bom dia!');
  });

  it('corta no limite', () => {
    expect(limparTextoIa('a'.repeat(50), 10)).toHaveLength(10);
  });
});

describe('preservouVariaveis', () => {
  it('exige as mesmas variáveis {{...}}', () => {
    expect(preservouVariaveis('Oi {{nome}}, tudo bem?', 'Olá, {{nome}}! Tudo bem?')).toBe(true);
    expect(preservouVariaveis('Oi {{nome}}', 'Olá, Maria')).toBe(false);
    expect(preservouVariaveis('sem variável', 'Oi {{nome}}')).toBe(false);
    expect(preservouVariaveis('sem variável', 'ainda sem')).toBe(true);
  });
});

describe('lerSugestoes', () => {
  it('lê {"sugestoes": [...]}, limpa, tira repetidas e fica com 3', () => {
    const bruto = '```json\n{"sugestoes": ["**Claro!**", "claro!", "Posso ajudar?", 3, "", "Um momento", "Quarta"]}\n```';
    expect(lerSugestoes(bruto)).toEqual(['*Claro!*', 'Posso ajudar?', 'Um momento']);
  });
  it('aceita um array direto e devolve [] para texto que não é JSON', () => {
    expect(lerSugestoes('["a", "b"]')).toEqual(['a', 'b']);
    expect(lerSugestoes('não é json')).toEqual([]);
  });
});

describe('prompts', () => {
  it('linha da mensagem: texto, mídia com legenda, áudio com transcrição e apagada', () => {
    const base = { transcricao: null, apagada_em: null, texto: null } as const;
    expect(linhaDaMensagem({ ...base, direcao: 'entrada', tipo: 'texto', texto: 'Oi' })).toBe('Cliente: Oi');
    expect(linhaDaMensagem({ ...base, direcao: 'saida', tipo: 'imagem', texto: 'catálogo' })).toBe('Atendente: [imagem] catálogo');
    expect(linhaDaMensagem({ ...base, direcao: 'entrada', tipo: 'audio', transcricao: 'quero saber o preço' })).toBe(
      'Cliente: [áudio] quero saber o preço',
    );
    expect(linhaDaMensagem({ ...base, direcao: 'entrada', tipo: 'figurinha' })).toBe('Cliente: [figurinha]');
    expect(linhaDaMensagem({ ...base, direcao: 'entrada', tipo: 'texto', texto: 'x', apagada_em: '2026-01-01' })).toBe(
      'Cliente: [mensagem apagada]',
    );
  });

  it('o texto do atendente e a conversa vão delimitados, com a regra de não inventar', () => {
    const m = promptMelhorar('formal', 'oi tudo bem');
    expect(m.usuario).toBe('<texto>\noi tudo bem\n</texto>');
    expect(m.sistema).toMatch(/Não invente informação/);
    expect(m.sistema).toMatch(/\{\{nome\}\}/);
    const c = promptCopiloto([{ direcao: 'entrada', tipo: 'texto', texto: 'Oi', transcricao: null, apagada_em: null }]);
    expect(c.usuario).toBe('<conversa>\nCliente: Oi\n</conversa>');
    expect(c.sistema).toMatch(/"sugestoes"/);
  });
});

describe('limparTranscricao', () => {
  it('só tira invisíveis, normaliza quebras e corta; não mexe no que foi falado', () => {
    expect(limparTranscricao('  Segue o orçamento: **mil** reais\r\n"ok"\u200B  ', 100)).toBe(
      'Segue o orçamento: **mil** reais\n"ok"',
    );
    expect(limparTranscricao('Aqui está:\nfalei isso', 100)).toBe('Aqui está:\nfalei isso');
    expect(limparTranscricao('a'.repeat(50), 10)).toHaveLength(10);
  });
});
