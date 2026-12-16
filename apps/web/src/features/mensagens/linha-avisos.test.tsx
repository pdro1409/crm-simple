import { render, screen } from '@testing-library/react'
import { Flag } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import type { ItemLinha } from '../notas/linha-tempo'
import { AvisoSistema } from './AvisoSistema'
import { idsComCabecalho, mesclarLinhaDoTempo, rotuloAviso } from './linha-avisos'

type M = { id: string; criado_em: string }
type N = { id: string; criado_em: string }

const mensagem = (id: string, criado_em: string, posicao: 'unica' | 'primeira' | 'meio' | 'ultima', novoDia = false) =>
  ({ tipo: 'mensagem', mensagem: { id, criado_em }, novoDia, posicao }) as const
const aviso = (id: string, criado_em: string) => ({ id, criado_em })

const resumo = (itens: ReturnType<typeof mesclarLinhaDoTempo<M, N, ReturnType<typeof aviso>>>) =>
  itens.map((i) =>
    i.tipo === 'mensagem' ? `${i.mensagem.id}:${i.posicao}${i.novoDia ? '+dia' : ''}` : i.tipo === 'aviso' ? `aviso:${i.aviso.id}${i.novoDia ? '+dia' : ''}` : `nota:${i.nota.id}`,
  )

describe('mesclarLinhaDoTempo', () => {
  const linha: ItemLinha<M, N>[] = [
    mensagem('m1', '2026-12-08T10:00:00Z', 'primeira', true),
    mensagem('m2', '2026-12-08T10:05:00Z', 'meio'),
    mensagem('m3', '2026-12-08T10:10:00Z', 'ultima'),
  ]

  it('sem avisos, devolve a mesma linha', () => {
    expect(resumo(mesclarLinhaDoTempo(linha, []))).toEqual(['m1:primeira+dia', 'm2:meio', 'm3:ultima'])
  })

  it('intercala por horário e quebra o grupo em volta do aviso', () => {
    const r = mesclarLinhaDoTempo(linha, [aviso('a1', '2026-12-08T10:07:00Z')])
    expect(resumo(r)).toEqual(['m1:primeira+dia', 'm2:ultima', 'aviso:a1', 'm3:unica'])
  })

  it('empate de horário: o aviso vem depois da mensagem; avisos fora de ordem são ordenados', () => {
    const r = mesclarLinhaDoTempo(linha, [aviso('a2', '2026-12-08T10:20:00Z'), aviso('a1', '2026-12-08T10:05:00Z')])
    expect(resumo(r)).toEqual(['m1:primeira+dia', 'm2:ultima', 'aviso:a1', 'm3:unica', 'aviso:a2'])
  })

  it('refaz o separador de dia: aviso num dia novo leva o separador', () => {
    const umDia: ItemLinha<M, N>[] = [mensagem('m1', '2026-12-07T12:00:00', 'unica', true)]
    const r = mesclarLinhaDoTempo(umDia, [aviso('a1', '2026-12-08T12:00:00')])
    expect(resumo(r)).toEqual(['m1:unica+dia', 'aviso:a1+dia'])
  })

  it('com páginas antigas por carregar (`desde`), avisos mais antigos ficam de fora', () => {
    const r = mesclarLinhaDoTempo(linha, [aviso('velho', '2026-12-01T10:00:00Z')], { desde: '2026-12-08T10:00:00Z' })
    expect(resumo(r)).toEqual(['m1:primeira+dia', 'm2:meio', 'm3:ultima'])
  })

  it('notas passam intactas', () => {
    const comNota: ItemLinha<M, N>[] = [
      { tipo: 'nota', nota: { id: 'n1', criado_em: '2026-12-08T09:00:00Z' }, novoDia: true },
      mensagem('m1', '2026-12-08T10:00:00Z', 'unica'),
    ]
    const r = mesclarLinhaDoTempo(comNota, [aviso('a1', '2026-12-08T09:30:00Z')])
    expect(resumo(r)).toEqual(['nota:n1', 'aviso:a1', 'm1:unica'])
  })
})

describe('idsComCabecalho', () => {
  it('primeira de cada grupo; a chamada passa o cabeçalho para a próxima bolha; nota/aviso cortam a pendência', () => {
    const msgT = (id: string, posicao: 'unica' | 'primeira' | 'meio' | 'ultima', tipo = 'texto') =>
      ({ tipo: 'mensagem', mensagem: { id, tipo }, posicao }) as const
    const ids = idsComCabecalho([
      msgT('m1', 'primeira'),
      msgT('m2', 'ultima'),
      msgT('c1', 'primeira', 'chamada'),
      msgT('m3', 'ultima'),
      msgT('c2', 'unica', 'chamada'),
      { tipo: 'aviso' },
      msgT('m4', 'unica'),
    ])
    expect([...ids]).toEqual(['m1', 'm3', 'm4'])
  })
})

describe('AvisoSistema', () => {
  it('pílula com dia da semana, hora e o conteúdo', () => {
    const data = new Date(2026, 11, 16, 15, 0).toISOString()
    render(
      <AvisoSistema
        data={data}
        icone={<Flag />}
        conteudo={
          <>
            <strong className="font-semibold">Atendente Teste</strong> finalizou o atendimento #14803
          </>
        }
      />,
    )
    const aviso = screen.getByTestId('aviso-sistema')
    expect(aviso).toHaveTextContent('quarta-feira 15:00 - Atendente Teste finalizou o atendimento #14803')
    expect(screen.getByText('Atendente Teste')).toHaveClass('font-semibold')
    expect(aviso.querySelector('time')).toHaveAttribute('dateTime', data)
    expect(aviso.querySelector('svg')).not.toBeNull()
  })

  it('data inválida: só o conteúdo', () => {
    expect(rotuloAviso('nada')).toBe('')
    render(<AvisoSistema data="nada" conteudo="Espera encerrada" />)
    expect(screen.getByTestId('aviso-sistema')).toHaveTextContent(/^Espera encerrada$/)
  })
})
