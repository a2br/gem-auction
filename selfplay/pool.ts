// Plays batches of games on worker threads.
// A job is { seats: [agent index...], seed, chart }; agents is a list of agent specs.
// Results come back in job order as arrays of final totals.

import * as os from 'node:os';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { makeAgent, playGame } from './agents.ts';
import type { AgentSpec } from './agents.ts';

export interface Job { seats: number[]; seed: number; chart: string }
interface Batch { id: number; agents: AgentSpec[]; jobs: Job[] }
interface Done { id: number; out: number[][] }

if (!isMainThread && parentPort) {
  const port = parentPort;
  port.on('message', ({ id, agents, jobs }: Batch) => {
    const made = agents.map(makeAgent);
    const out = jobs.map((j) => playGame(j.seats.map((a) => made[a]), j.seed, j.chart));
    port.postMessage({ id, out } satisfies Done);
  });
}

export class Pool {
  workers: Worker[];
  pending = new Map<number, (out: number[][]) => void>();
  next = 0;

  constructor(size = Math.max(1, os.cpus().length - 1)) {
    this.workers = Array.from({ length: size }, () => new Worker(new URL('./pool.ts', import.meta.url)));
    for (const w of this.workers) {
      w.on('message', ({ id, out }: Done) => { this.pending.get(id)?.(out); this.pending.delete(id); });
      w.on('error', (e) => { console.error(e); process.exit(1); });
    }
  }

  async run(agents: AgentSpec[], jobs: Job[]): Promise<number[][]> {
    const k = this.workers.length;
    const chunk = Math.ceil(jobs.length / k);
    const parts = await Promise.all(this.workers.map((w, i) => {
      const slice = jobs.slice(i * chunk, (i + 1) * chunk);
      if (!slice.length) return [];
      const id = this.next++;
      return new Promise<number[][]>((resolve) => { this.pending.set(id, resolve); w.postMessage({ id, agents, jobs: slice } satisfies Batch); });
    }));
    return parts.flat();
  }

  close() { for (const w of this.workers) w.terminate(); }
}
