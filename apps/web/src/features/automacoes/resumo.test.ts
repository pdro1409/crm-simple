import { describe, expect, it } from 'vitest'
import { ehMensagemDeCampo, erroEspera, pendenciasNo, referenciaQuebrada, resumoNo, textoGatilho, type Referencias } from './resumo'
import { REFERENCIAS_VAZIAS } from './resumo'

const refs: Referencias = {
  carregado: true,
  etapas: new Map([['e1', { nome: 'Novo', funilNome: 'Atendimento' }]]),
  tags: new Map([['t1', { nome: 'VIP' }]]),
  membros: new Map([
    ['u1', { nome: 'Carlos' }],
    ['u2', { nome: 'Juliana' }],
    ['u3', { nome: 'Rafael' }],
  ]),
  conexoes: new Map([['c1', { nome: 'Recepção' }]]),
}

describe('textoGatilho', () => {
  it('cada tipo em texto curto', () => {
    expect(textoGatilho({ tipo: 'lead_entrou_etapa', etapaId: 'e1' }, refs)).toBe('Negócio entrou em Novo · Atendimento')
    expect(textoGatilho({ tipo: 'lead_novo', conexaoId: 'c1' }, refs)).toBe('Lead novo · Recepção')
    expect(textoGatilho({ tipo: 'lead_novo' }, refs)).toBe('Lead novo')
    expect(textoGatilho({ tipo: 'mensagem_recebida', palavraChave: ' orçamento ', conexaoId: 'c1' }, refs)).toBe(
      'Mensagem recebida com “orçamento” · Recepção',
    )
    expect(textoGatilho({ tipo: 'tag_aplicada', tagId: 't1' }, refs)).toBe('Tag VIP aplicada')
    expect(textoGatilho({ tipo: 'manual' }, refs)).toBe('Disparo manual')
    expect(textoGatilho(null, refs)).toBe('Gatilho não escolhido')
  })

  it('referência excluída só aparece depois de carregar', () => {
    expect(textoGatilho({ tipo: 'lead_entrou_etapa', etapaId: 'x' }, refs)).toBe('Negócio entrou em etapa excluída')
    expect(textoGatilho({ tipo: 'lead_entrou_etapa', etapaId: 'x' }, REFERENCIAS_VAZIAS)).toBe('Negócio entrou na etapa')
    expect(textoGatilho({ tipo: 'lead_entrou_etapa' }, refs)).toBe('Negócio entrou na etapa · etapa não escolhida')
  })
})

describe('resumoNo', () => {
  it('mensagem: texto numa linha, mídia com nome do arquivo', () => {
    expect(resumoNo({ tipo: 'enviar_mensagem', config: { tipo: 'texto', texto: 'Oi\n\n  tudo bem?' } }, refs)).toBe('Oi tudo bem?')
    expect(resumoNo({ tipo: 'enviar_mensagem', config: { tipo: 'texto', texto: '  ' } }, refs)).toBe('Mensagem sem texto')
    expect(resumoNo({ tipo: 'enviar_mensagem', config: { tipo: 'imagem', midia: { nome: 'a.png' } } }, refs)).toBe('Imagem · a.png')
    expect(resumoNo({ tipo: 'enviar_mensagem', config: { tipo: 'documento' } }, refs)).toBe('Documento · arquivo não escolhido')
  })

  it('rodízio lista até 2 nomes', () => {
    expect(resumoNo({ tipo: 'rodizio', config: { usuarioIds: ['u1', 'u2'], soSemResponsavel: false } }, refs)).toBe(
      'Entre Carlos e Juliana',
    )
    expect(resumoNo({ tipo: 'rodizio', config: { usuarioIds: ['u1', 'u2', 'u3'] } }, refs)).toBe(
      'Entre Carlos, Juliana e mais 1 · só sem responsável',
    )
    expect(resumoNo({ tipo: 'rodizio', config: { usuarioIds: [] } }, refs)).toBe('Ninguém escolhido')
  })

  it('esperas, etapa, tag e condição', () => {
    expect(resumoNo({ tipo: 'esperar_tempo', config: { quantidade: 1, unidade: 'dias' } }, refs)).toBe('Por 1 dia')
    expect(resumoNo({ tipo: 'esperar_resposta', config: { quantidade: 4, unidade: 'horas' } }, refs)).toBe('Até 4 horas pela resposta')
    expect(resumoNo({ tipo: 'esperar_tempo', config: {} }, refs)).toBe('Tempo não definido')
    expect(resumoNo({ tipo: 'mover_etapa', config: { etapaId: 'e1' } }, refs)).toBe('Para Novo · Atendimento')
    expect(resumoNo({ tipo: 'mover_etapa', config: { etapaId: 'x' } }, refs)).toBe('Para etapa excluída')
    expect(resumoNo({ tipo: 'remover_tag', config: { tagId: 't1' } }, refs)).toBe('Tag VIP')
    expect(resumoNo({ tipo: 'condicao', config: { teste: 'tem_tag', tagId: 't1' } }, refs)).toMatch(/VIP\?$/)
  })
})

describe('referenciaQuebrada', () => {
  it('aponta etapa, tag, pessoa e conexão que sumiram', () => {
    expect(referenciaQuebrada({ tipo: 'mover_etapa', config: { etapaId: 'x' } }, refs)).toBe('Etapa excluída: escolha outra')
    expect(referenciaQuebrada({ tipo: 'aplicar_tag', config: { tagId: 'x' } }, refs)).toBe('Tag excluída: escolha outra')
    expect(referenciaQuebrada({ tipo: 'rodizio', config: { usuarioIds: ['u1', 'x'] } }, refs)).toBe('Pessoa removida: escolha outra')
    expect(referenciaQuebrada({ tipo: 'gatilho', config: { tipo: 'lead_novo', conexaoId: 'x' } }, refs)).toBe(
      'Conexão excluída: escolha outra',
    )
  })
  it('nada quebrado, campo vazio ou referências ainda não carregadas: null', () => {
    expect(referenciaQuebrada({ tipo: 'mover_etapa', config: { etapaId: 'e1' } }, refs)).toBeNull()
    expect(referenciaQuebrada({ tipo: 'mover_etapa', config: {} }, refs)).toBeNull()
    expect(referenciaQuebrada({ tipo: 'mover_etapa', config: { etapaId: 'x' } }, REFERENCIAS_VAZIAS)).toBeNull()
    expect(referenciaQuebrada({ tipo: 'condicao', config: { teste: 'tem_responsavel' } }, refs)).toBeNull()
  })
})

describe('pendências e esperas', () => {
  it('mensagens curtas para o que falta', () => {
    expect(pendenciasNo({ tipo: 'enviar_mensagem', config: { tipo: 'texto', texto: '' } })).toEqual(['Escreva o texto da mensagem'])
    expect(pendenciasNo({ tipo: 'enviar_mensagem', config: { tipo: 'imagem' } })).toEqual(['Escolha o arquivo da mensagem'])
    expect(pendenciasNo({ tipo: 'rodizio', config: { usuarioIds: [] } })).toEqual(['Escolha ao menos 1 pessoa'])
    expect(pendenciasNo({ tipo: 'gatilho', config: { tipo: 'lead_entrou_etapa' } })).toEqual(['Escolha a etapa do gatilho'])
    expect(pendenciasNo({ tipo: 'esperar_horario_comercial', config: {} })).toEqual([])
  })
  it('espera entre 1 minuto e 30 dias, inteira', () => {
    expect(erroEspera({ quantidade: 30, unidade: 'dias' })).toBeNull()
    expect(erroEspera({ quantidade: 31, unidade: 'dias' })).toBe('Entre 1 minuto e 30 dias.')
    expect(erroEspera({ quantidade: 1.5, unidade: 'horas' })).toBe('Informe um número inteiro maior que zero.')
    expect(erroEspera({ quantidade: 0, unidade: 'minutos' })).toBe('Informe um número inteiro maior que zero.')
  })
  it('reconhece mensagem crua da validação de forma', () => {
    expect(ehMensagemDeCampo('config.texto: Required')).toBe(true)
    expect(ehMensagemDeCampo('A etapa escolhida não existe mais.')).toBe(false)
  })
})
