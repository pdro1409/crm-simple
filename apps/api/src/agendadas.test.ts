import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarLoopAgendadas } from './agendadas.js';
import { logSilencioso } from './log.js';

describe('loop do agendador', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('roda um ciclo a cada intervalo, sem sobrepor, e sobrevive a erro do ciclo', async () => {
    const inicios: number[] = [];
    let liberar: (() => void) | null = null;
    const ciclo = vi.fn(async () => {
      inicios.push(Date.now());
      if (inicios.length === 2) throw new Error('falhou');
      if (inicios.length === 3) await new Promise<void>((r) => (liberar = r));
    });
    const loop = iniciarLoopAgendadas({ log: logSilencioso }, { intervaloMs: 30_000, ciclo });
    const t0 = Date.now();

    await vi.advanceTimersByTimeAsync(29_999);
    expect(ciclo).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(ciclo).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000); // 2º ciclo lança erro
    await vi.advanceTimersByTimeAsync(30_000); // 3º ciclo fica preso
    expect(ciclo).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(ciclo).toHaveBeenCalledTimes(3); // não sobrepõe
    liberar!();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(ciclo).toHaveBeenCalledTimes(4);
    expect(inicios.slice(0, 3).map((t) => t - t0)).toEqual([30_000, 60_000, 90_000]);
    await loop.parar();
  });

  it('parar espera o ciclo em andamento, avisa o ciclo e não marca outro', async () => {
    let liberar: (() => void) | null = null;
    let parandoVisto: boolean | null = null;
    const ciclo = vi.fn(async (parando: () => boolean) => {
      await new Promise<void>((r) => (liberar = r));
      parandoVisto = parando();
    });
    const loop = iniciarLoopAgendadas({ log: logSilencioso }, { intervaloMs: 1_000, ciclo });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(ciclo).toHaveBeenCalledTimes(1);

    let parou = false;
    const p = loop.parar().then(() => (parou = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(parou).toBe(false);
    liberar!();
    await p;
    expect(parandoVisto).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(ciclo).toHaveBeenCalledTimes(1);
  });
});
