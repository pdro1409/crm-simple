import { describe, expect, it } from 'vitest'
import {
  dataCompleta,
  descreverMovimento,
  duracao,
  formatarTelefone,
  iniciais,
  nomeOuTelefone,
  previaMensagem,
  rotuloDia,
  tempoCurto,
  tempoRelativo,
} from './formato'

describe('formatarTelefone', () => {
  it('formata celular BR com nono dígito', () => {
    expect(formatarTelefone('5511987654321')).toBe('(11) 98765-4321')
  })
  it('formata fixo BR', () => {
    expect(formatarTelefone('551133334444')).toBe('(11) 3333-4444')
  })
  it('número estrangeiro vira +dígitos', () => {
    expect(formatarTelefone('14155550100')).toBe('+14155550100')
  })
  it('vazio', () => {
    expect(formatarTelefone(null)).toBe('')
  })
})

describe('nomeOuTelefone e iniciais', () => {
  it('usa o nome quando existe', () => {
    expect(nomeOuTelefone('  Ana Souza ', '5511987654321')).toBe('Ana Souza')
  })
  it('cai no telefone formatado', () => {
    expect(nomeOuTelefone(null, '5511987654321')).toBe('(11) 98765-4321')
  })
  it('iniciais de primeiro e último nome', () => {
    expect(iniciais('ana maria souza')).toBe('AS')
    expect(iniciais('Pedro')).toBe('P')
    expect(iniciais('(11) 98765-4321')).toBe('#')
    expect(iniciais('')).toBe('?')
  })

  it('iniciais por grafema, ignorando emoji e símbolos', () => {
    expect(iniciais('Juliana 🌸')).toBe('J')
    expect(iniciais('🌸 Juliana Prado')).toBe('JP')
    expect(iniciais('Ana 💼 Souza ✨')).toBe('AS')
    expect(iniciais('Érica — Loja')).toBe('ÉL')
    expect(iniciais('E\u0301rica Lima')).toBe('ÉL')
    expect(iniciais('🌸🌸')).toBe('?')
    expect(iniciais('—')).toBe('—')
    expect(iniciais('João (Vendas)')).toBe('JV')
  })
})

describe('previaMensagem', () => {
  it('texto é cortado em 140', () => {
    expect(previaMensagem('texto', 'a'.repeat(200))).toHaveLength(140)
  })
  it('mídia com e sem legenda', () => {
    expect(previaMensagem('imagem', null)).toBe('📷 Imagem')
    expect(previaMensagem('imagem', 'foto da casa')).toBe('📷 foto da casa')
    expect(previaMensagem('audio', 'ignorado')).toBe('🎤 Áudio')
    expect(previaMensagem('documento', '')).toBe('📄 Documento')
    expect(previaMensagem('video', null)).toBe('🎬 Vídeo')
    expect(previaMensagem('nao_suportada', null)).toBe('Mensagem não suportada')
    expect(previaMensagem('nao_suportada', 'Figurinha')).toBe('Figurinha')
  })
})

describe('tempoRelativo', () => {
  const agora = new Date(2026, 11, 8, 15, 0, 0) // ter, 08/12/2026 15:00

  it('menos de um minuto', () => {
    expect(tempoRelativo(new Date(2026, 11, 8, 14, 59, 30), agora)).toBe('agora')
  })
  it('minutos', () => {
    expect(tempoRelativo(new Date(2026, 11, 8, 14, 35), agora)).toBe('25 min')
  })
  it('hoje mostra a hora', () => {
    expect(tempoRelativo(new Date(2026, 11, 8, 9, 5), agora)).toBe('09:05')
  })
  it('ontem', () => {
    expect(tempoRelativo(new Date(2026, 11, 7, 23, 50), agora)).toBe('ontem')
  })
  it('dia da semana até 6 dias', () => {
    expect(tempoRelativo(new Date(2026, 11, 4, 10, 0), agora)).toBe('sex')
  })
  it('mesmo ano', () => {
    expect(tempoRelativo(new Date(2026, 10, 12, 10, 0), agora)).toBe('12/11')
  })
  it('outro ano', () => {
    expect(tempoRelativo(new Date(2025, 0, 3, 10, 0), agora)).toBe('03/01/25')
  })
  it('nulo ou inválido', () => {
    expect(tempoRelativo(null, agora)).toBe('')
    expect(tempoRelativo('xx', agora)).toBe('')
  })
  it('aceita string ISO', () => {
    expect(tempoRelativo(new Date(2026, 11, 8, 14, 50).toISOString(), agora)).toBe('10 min')
  })
})

describe('rotuloDia', () => {
  const agora = new Date(2026, 11, 8, 15, 0)
  it('hoje, ontem e data', () => {
    expect(rotuloDia(new Date(2026, 11, 8, 1), agora)).toBe('Hoje')
    expect(rotuloDia(new Date(2026, 11, 7, 23), agora)).toBe('Ontem')
    expect(rotuloDia(new Date(2026, 10, 12), agora)).toBe('12 de novembro')
    expect(rotuloDia(new Date(2025, 2, 1), agora)).toBe('1 de março de 2025')
  })
})

describe('descreverMovimento', () => {
  it('entrada, reentrada e manual', () => {
    expect(descreverMovimento({ motivo: 'entrada', para_etapa_nome: 'Novo', usuario_id: null })).toBe(
      'Entrou em Novo',
    )
    expect(
      descreverMovimento({ motivo: 'reentrada_automatica', para_etapa_nome: 'Novo', usuario_id: null }),
    ).toBe('Voltou para Novo (mensagem nova)')
    expect(descreverMovimento({ motivo: 'manual', para_etapa_nome: 'Ganho', usuario_id: 'u' }, 'Fulano')).toBe(
      'Movido para Ganho por Fulano',
    )
  })
})

describe('duracao', () => {
  it('m:ss', () => {
    expect(duracao(0)).toBe('0:00')
    expect(duracao(65)).toBe('1:05')
  })
})

describe('tempoCurto (último contato no card)', () => {
  // Horário local, como a tela mostra.
  const agora = new Date(2026, 11, 8, 14, 30)
  const antes = (ms: number) => new Date(agora.getTime() - ms)

  it('agora, minutos e horas', () => {
    expect(tempoCurto(antes(20_000), agora)).toBe('agora')
    expect(tempoCurto(antes(12 * 60_000), agora)).toBe('12m')
    expect(tempoCurto(antes(59 * 60_000 + 59_000), agora)).toBe('59m')
    expect(tempoCurto(antes(3 * 3_600_000), agora)).toBe('3h')
  })

  it('menos de 24 h ainda é hora, mesmo que tenha sido ontem', () => {
    const madrugada = new Date(2026, 11, 8, 1, 0)
    expect(tempoCurto(new Date(2026, 11, 7, 22, 0), madrugada)).toBe('3h')
  })

  it('ontem e dias', () => {
    expect(tempoCurto(new Date(2026, 11, 7, 9, 0), agora)).toBe('ontem')
    expect(tempoCurto(new Date(2026, 11, 3, 18, 0), agora)).toBe('5d')
    expect(tempoCurto(new Date(2026, 11, 2, 18, 0), agora)).toBe('6d')
  })

  it('uma semana ou mais: dia e mês; outro ano leva o ano', () => {
    expect(tempoCurto(new Date(2026, 11, 1, 10, 0), agora)).toBe('1 dez')
    expect(tempoCurto(new Date(2026, 2, 15, 10, 0), agora)).toBe('15 mar')
    expect(tempoCurto(new Date(2025, 11, 8, 10, 0), agora)).toBe('8 dez 25')
  })

  it('vazio, inválido ou no futuro', () => {
    expect(tempoCurto(null, agora)).toBe('')
    expect(tempoCurto('não é data', agora)).toBe('')
    expect(tempoCurto(new Date(agora.getTime() + 60_000), agora)).toBe('agora')
  })
})

describe('dataCompleta', () => {
  it('dd/MM/yyyy', () => {
    expect(dataCompleta(new Date(2026, 11, 8, 23, 59))).toBe('08/12/2026')
    expect(dataCompleta('não é data')).toBe('')
  })
})

describe('descreverMovimento (eventos da ficha)', () => {
  const base = { motivo: null, para_etapa_nome: null, usuario_id: 'u' }
  it('dado alterado, documento revelado, telefones e anotações, sem valores', () => {
    expect(descreverMovimento({ ...base, tipo: 'dado_alterado', campo: 'email' }, 'Maria')).toBe('Maria alterou o e-mail')
    expect(descreverMovimento({ ...base, tipo: 'documento_revelado', campo: 'cpf' }, 'Maria')).toBe('Maria revelou o CPF')
    expect(descreverMovimento({ ...base, tipo: 'documento_revelado', campo: 'cnpj' }, 'Maria')).toBe('Maria revelou o CNPJ')
    expect(descreverMovimento({ ...base, tipo: 'anotacao_adicionada', campo: null }, 'Maria')).toBe(
      'Maria adicionou uma anotação',
    )
    expect(descreverMovimento({ ...base, tipo: 'telefone_removido', campo: null }, null)).toBe('Alguém removeu um telefone')
  })
})
