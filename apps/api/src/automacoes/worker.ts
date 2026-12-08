import type { Deps } from '../deps.js';
import { descreverErro } from '../log.js';
import { ErroBanco, processarExecucao, type ExecucaoReivindicada, type OpcoesMotor } from './motor.js';

export interface OpcoesWorker extends OpcoesMotor {
  /** Intervalo entre voltas. */
  intervaloMs?: number;
  /** Eventos consumidos por volta. */
  eventosPorVolta?: number;
  /** Execuções reivindicadas por volta. */
  execucoesPorVolta?: number;
  /** Máximo de execuções de uma mesma conta por volta (justiça entre contas). */
  execucoesPorConta?: number;
  /** Duração do lease de cada execução reivindicada. */
  leaseSegundos?: number;
  /** Execuções processadas ao mesmo tempo dentro de uma volta. */
  concorrencia?: number;
  /** Intervalo da limpeza de eventos antigos. */
  limpezaMs?: number;
}

export const PADROES_WORKER = {
  intervaloMs: 5000,
  eventosPorVolta: 50,
  execucoesPorVolta: 50,
  execucoesPorConta: 10,
  leaseSegundos: 120,
  concorrencia: 5,
  limpezaMs: 60 * 60_000,
} as const;

export interface ResumoVolta {
  eventos: number;
  execucoes: number;
  erros: number;
  abandonadas: number;
  /** Reivindicadas e devolvidas à fila sem começar (worker parando). */
  devolvidas: number;
}

export interface WorkerAutomacoes {
  /** Começa o laço (uma volta a cada `intervaloMs`). */
  iniciar(): void;
  /**
   * Para de pegar trabalho: devolve na hora à fila as execuções reivindicadas que ainda não começaram e espera
   * as em andamento terminarem, por até `ms`. Devolve true se terminou a tempo.
   */
  parar(ms?: number): Promise<boolean>;
  /** Roda uma volta agora (testes e laço). Não roda duas ao mesmo tempo: espera a atual. */
  executarVolta(): Promise<ResumoVolta>;
}

export function criarWorker(deps: Deps, opcoes: OpcoesWorker = {}): WorkerAutomacoes {
  const o = { ...PADROES_WORKER, ...opcoes };
  let timer: NodeJS.Timeout | null = null;
  let rodando = false;
  let parando = false;
  let voltaAtual: Promise<ResumoVolta> | null = null;
  let ultimaLimpeza = 0;
  /** Fila da volta em andamento (reivindicadas que nenhum trabalhador pegou ainda). */
  let filaAtual: ExecucaoReivindicada[] = [];
  let resumoAtual: ResumoVolta | null = null;
  /** Devoluções em andamento (a volta só termina depois delas, para o resumo sair completo). */
  const devolucoes = new Set<Promise<unknown>>();

  /** Devolve à fila do banco, sem contar tentativa, as reivindicadas que ainda não começaram. */
  function devolverRestantes(resumo: ResumoVolta | null): Promise<unknown> {
    const restantes = filaAtual.splice(0);
    if (restantes.length === 0) return Promise.resolve();
    const p = Promise.all(
      restantes.map(async (exec) => {
        const r = await deps.supabase.rpc('automacao_devolver_lease', {
          p_execucao_id: exec.id,
          p_trava_token: exec.trava_token,
        });
        if (r.error) deps.log.warn('automação: falha ao devolver o lease', { execucaoId: exec.id, erro: r.error.message });
        else if (resumo) resumo.devolvidas++;
      }),
    ).finally(() => devolucoes.delete(p));
    devolucoes.add(p);
    return p;
  }

  async function volta(): Promise<ResumoVolta> {
    const resumo: ResumoVolta = { eventos: 0, execucoes: 0, erros: 0, abandonadas: 0, devolvidas: 0 };

    // Falha no consumo (banco fora, evento que derruba a função inteira) não impede de rodar as execuções.
    try {
      const ev = await deps.supabase.rpc('automacoes_consumir_eventos', { p_limite: o.eventosPorVolta });
      if (ev.error) throw new ErroBanco(ev.error.code, ev.error.message);
      resumo.eventos = ev.data ?? 0;
    } catch (e) {
      deps.log.error('automação: falha ao consumir eventos', descreverErro(e));
    }
    if (parando) return resumo;

    const rv = await deps.supabase.rpc('automacoes_reivindicar', {
      p_limite: o.execucoesPorVolta,
      p_lease_segundos: o.leaseSegundos,
      p_por_conta: o.execucoesPorConta,
    });
    if (rv.error) throw new ErroBanco(rv.error.code, rv.error.message);
    const fila: ExecucaoReivindicada[] = [...(rv.data ?? [])];
    resumo.execucoes = fila.length;
    filaAtual = fila;
    resumoAtual = resumo;
    // parar() chegou durante a reivindicação: nada começa.
    if (parando) await devolverRestantes(resumo);

    // Execuções independentes (cada uma com o seu lease); o mesmo lead é serializado pelas travas do SQL.
    // Parando (SIGTERM): parar() já devolveu o resto da fila; os trabalhadores só terminam a que estão rodando.
    const trabalhador = async () => {
      while (!parando) {
        const exec = fila.shift();
        if (!exec) return;
        const r = await processarExecucao(deps, exec, o);
        if (r === 'erro') resumo.erros++;
        if (r === 'abandonada') resumo.abandonadas++;
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.max(1, o.concorrencia) }, trabalhador));
      // Defesa: se sobrou alguma não iniciada, volta para a fila agora (sem esperar o lease vencer).
      await devolverRestantes(resumo);
    } finally {
      filaAtual = [];
      resumoAtual = null;
      await Promise.allSettled([...devolucoes]);
    }
    if (parando) return resumo;

    if (Date.now() - ultimaLimpeza >= o.limpezaMs) {
      ultimaLimpeza = Date.now();
      const lp = await deps.supabase.rpc('automacoes_limpar_eventos');
      if (lp.error) deps.log.warn('automação: falha na limpeza', { erro: lp.error.message });
      else if (lp.data) deps.log.info('automação: eventos e gatilhos ignorados antigos apagados', { quantidade: lp.data });
    }
    return resumo;
  }

  async function executarVolta(): Promise<ResumoVolta> {
    while (voltaAtual) await voltaAtual.catch(() => {});
    voltaAtual = volta().finally(() => {
      voltaAtual = null;
    });
    return voltaAtual;
  }

  function agendar() {
    if (parando) return;
    timer = setTimeout(() => {
      timer = null;
      void executarVolta()
        .then((r) => {
          if (r.execucoes > 0 || r.erros > 0) deps.log.info('automação: volta', { ...r });
        })
        .catch((e) => deps.log.error('automação: volta falhou', descreverErro(e)))
        .finally(agendar);
    }, o.intervaloMs);
    timer.unref?.();
  }

  return {
    iniciar() {
      if (rodando) return;
      rodando = true;
      parando = false;
      deps.log.info('automação: worker iniciado', { intervaloMs: o.intervaloMs });
      agendar();
    },
    async parar(ms = 25_000) {
      parando = true;
      rodando = false;
      if (timer) clearTimeout(timer);
      timer = null;
      const atual = voltaAtual;
      if (!atual) return true;
      // As não iniciadas voltam já para a fila (outro processo pode pegá-las sem esperar o lease vencer).
      const devolucao = devolverRestantes(resumoAtual).catch((e) =>
        deps.log.warn('automação: falha ao devolver a fila', descreverErro(e)),
      );
      let estourou = false;
      await Promise.race([
        Promise.all([atual.catch(() => {}), devolucao]),
        new Promise<void>((r) => {
          const t = setTimeout(() => {
            estourou = true;
            r();
          }, ms);
          t.unref?.();
        }),
      ]);
      return !estourou;
    },
    executarVolta,
  };
}
