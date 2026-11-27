'use strict';
// Plays batches of games on worker threads.
// A job is { seats: [agent index...], seed, chart }; agents is a list of agent specs.
// Results come back in job order as arrays of final totals.

const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort } = require('worker_threads');

if (!isMainThread) {
  const { makeAgent, playGame } = require('./agents');
  parentPort.on('message', ({ id, agents, jobs }) => {
    const made = agents.map(makeAgent);
    const out = jobs.map((j) => playGame(j.seats.map((a) => made[a]), j.seed, j.chart));
    parentPort.postMessage({ id, out });
  });
}

class Pool {
  constructor(size = Math.max(1, os.cpus().length - 1)) {
    this.workers = Array.from({ length: size }, () => new Worker(path.join(__dirname, 'pool.js')));
    this.pending = new Map();
    this.next = 0;
    for (const w of this.workers) {
      w.on('message', ({ id, out }) => { this.pending.get(id)(out); this.pending.delete(id); });
      w.on('error', (e) => { console.error(e); process.exit(1); });
    }
  }

  async run(agents, jobs) {
    const k = this.workers.length;
    const chunk = Math.ceil(jobs.length / k);
    const parts = await Promise.all(this.workers.map((w, i) => {
      const slice = jobs.slice(i * chunk, (i + 1) * chunk);
      if (!slice.length) return [];
      const id = this.next++;
      return new Promise((resolve) => { this.pending.set(id, resolve); w.postMessage({ id, agents, jobs: slice }); });
    }));
    return parts.flat();
  }

  close() { for (const w of this.workers) w.terminate(); }
}

module.exports = { Pool };
