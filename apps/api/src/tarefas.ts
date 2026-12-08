import type { Logger } from './log.js';
import { descreverErro } from './log.js';

/** Fila de tarefas em segundo plano (download e upload de mídia do webhook), que dá para aguardar no desligamento. */
export interface Agendador {
  agendar: (tarefa: () => Promise<void>) => void;
  /** Espera as tarefas pendentes por até `ms`. Devolve quantas ainda estavam rodando no fim. */
  aguardar: (ms: number) => Promise<number>;
}

export function criarAgendador(log: Logger): Agendador {
  const pendentes = new Set<Promise<void>>();
  return {
    agendar(tarefa) {
      const p: Promise<void> = Promise.resolve()
        .then(tarefa)
        .catch((e) => log.error('tarefa em segundo plano falhou', descreverErro(e)))
        .finally(() => pendentes.delete(p));
      pendentes.add(p);
    },
    async aguardar(ms) {
      let estourou = false;
      const timer = new Promise<void>((r) => {
        const t = setTimeout(() => {
          estourou = true;
          r();
        }, ms);
        t.unref();
      });
      while (pendentes.size > 0 && !estourou) {
        await Promise.race([Promise.allSettled([...pendentes]), timer]);
      }
      return pendentes.size;
    },
  };
}
