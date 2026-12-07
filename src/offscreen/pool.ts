// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Several engines side by side (L3, stage 3): one engine is single-threaded, and the first screen
// of a page did not fit in 2 s on one (06.12 on the M5). Each engine is a Web Worker with its own
// copy of the models. Engines start only when work waits for them, so a selection or a short page
// costs one engine's memory.

import type { WorkerRequest, WorkerResponse } from '../engine/worker';

type Payload = WorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

export class Engine {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, (r: WorkerResponse) => void>();
  /** pair → model version loaded in this engine */
  readonly loaded = new Map<string, string>();

  constructor(make: () => Worker) {
    this.worker = make();
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      this.pending.get(e.data.id)?.(e.data);
      this.pending.delete(e.data.id);
    };
  }

  call(req: Payload, transfer: Transferable[] = []): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, (r) => (r.ok ? resolve(r.result) : reject(new Error(r.error))));
      this.worker.postMessage({ ...req, id }, transfer);
    });
  }
}

/** Lower runs first: a selection, then what is on screen, then the rest of the page. */
export const PRIORITY = { selection: 0, visible: 1, rest: 2 } as const;

interface Job<T> {
  priority: number;
  owner?: string;
  run: (e: Engine) => Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}

export class Pool {
  private engines: Engine[] = [];
  private idle: Engine[] = [];
  private queue: Job<unknown>[] = [];

  constructor(private make: () => Worker, public max: number) {}

  get size(): number { return this.engines.length; }

  run<T>(priority: number, run: (e: Engine) => Promise<T>, owner?: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const job = { priority, owner, run, resolve, reject } as Job<unknown>;
      // stable: equal priorities keep their order
      let i = this.queue.length;
      while (i > 0 && this.queue[i - 1].priority > priority) i--;
      this.queue.splice(i, 0, job);
      this.pump();
    });
  }

  /** Drop the queued jobs of one owner (a tab that pressed Stop); running ones finish. */
  cancel(owner: string): number {
    const keep: Job<unknown>[] = [];
    let n = 0;
    for (const j of this.queue) {
      if (j.owner === owner) { j.reject(new Error('cancelled')); n++; } else keep.push(j);
    }
    this.queue = keep;
    return n;
  }

  /** Every engine, started or not yet: model removal must reach all of them. */
  all(): Engine[] { return this.engines; }

  private pump(): void {
    while (this.queue.length) {
      let e = this.idle.pop();
      if (!e && this.engines.length < this.max) {
        e = new Engine(this.make);
        this.engines.push(e);
      }
      if (!e) return;
      const job = this.queue.shift()!;
      const engine = e;
      job.run(engine).then(job.resolve, job.reject).finally(() => {
        this.idle.push(engine);
        this.pump();
      });
    }
  }
}

/** How many engines: half the cores, at least one, at most three (memory: each holds the models). */
export function engineCount(cores = navigator.hardwareConcurrency || 2): number {
  return Math.max(1, Math.min(3, Math.floor(cores / 2)));
}
