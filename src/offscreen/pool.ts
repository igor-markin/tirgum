// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The engines (L3). Each engine is a Web Worker with its own copy of the models in its own
// WebAssembly memory, and that memory only grows: an engine with the big Hebrew model held about
// 1 GB (08.12, Brave showed 3.3 GB for three of them). So one engine by default (Igor 08.12), and
// an engine with no work for IDLE_MS is stopped: its worker ends and the memory goes back. The next
// job starts a fresh engine, which loads the models again (about a second).

import type { WorkerRequest, WorkerResponse } from '../engine/worker';

type Payload = WorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

export class Engine {
  private worker: Worker;
  private nextId = 1;
  private pending = new Map<number, (r: WorkerResponse) => void>();
  /** pair → model version loaded in this engine */
  readonly loaded = new Map<string, string>();
  /** a model in it was updated or removed: start afresh before the next job */
  stale = false;

  constructor(private make: () => Worker) {
    this.worker = this.spawn();
  }

  private spawn(): Worker {
    const w = this.make();
    w.onmessage = (e: MessageEvent<WorkerResponse>) => {
      this.pending.get(e.data.id)?.(e.data);
      this.pending.delete(e.data.id);
    };
    return w;
  }

  /**
   * A fresh worker with no models, instead of unloading one: the engine's memory never shrinks, and
   * translating with a model loaded after another was deleted hit «memory access out of bounds»
   * (08.12, e2e: big deleted, then tiny). Call it only while no request is in flight.
   */
  restart(): void {
    this.worker.terminate();
    this.loaded.clear();
    this.stale = false;
    this.worker = this.spawn();
  }

  private stopped = false;

  call(req: Payload, transfer: Transferable[] = []): Promise<unknown> {
    if (this.stopped) return Promise.reject(new Error('stopped'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, (r) => (r.ok ? resolve(r.result) : reject(new Error(r.error))));
      this.worker.postMessage({ ...req, id }, transfer);
    });
  }

  /** End the worker: its memory goes back to the system. */
  stop(): void {
    this.stopped = true;
    this.worker.terminate();
    for (const done of this.pending.values()) done({ id: 0, ok: false, error: 'stopped' });
    this.pending.clear();
    this.loaded.clear();
  }
}

/** An engine with no work this long is stopped. */
export const IDLE_MS = 3 * 60_000;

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
  private timers = new Map<Engine, ReturnType<typeof setTimeout>>();

  constructor(private make: () => Worker, public max: number, public idleMs = IDLE_MS) {}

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

  /** Every running engine: model removal must reach all of them. */
  all(): Engine[] { return this.engines; }

  /** Stop an engine now (idle or busy: a busy one's job fails). */
  private stop(e: Engine): void {
    clearTimeout(this.timers.get(e));
    this.timers.delete(e);
    this.engines = this.engines.filter((x) => x !== e);
    this.idle = this.idle.filter((x) => x !== e);
    e.stop();
  }

  /** Stop the idle engines past the limit (after max was lowered), the rest when IDLE_MS passes. */
  private rest(e: Engine): void {
    if (this.engines.length > this.max) { this.stop(e); return; }
    this.idle.push(e);
    this.timers.set(e, setTimeout(() => this.stop(e), this.idleMs));
  }

  private pump(): void {
    while (this.queue.length) {
      let e = this.idle.pop();
      if (e) { clearTimeout(this.timers.get(e)); this.timers.delete(e); }
      if (!e && this.engines.length < this.max) {
        e = new Engine(this.make);
        this.engines.push(e);
      }
      if (!e) return;
      const job = this.queue.shift()!;
      const engine = e;
      job.run(engine).then(job.resolve, job.reject).finally(() => {
        if (this.engines.includes(engine)) this.rest(engine);
        this.pump();
      });
    }
  }
}

/**
 * How many engines: one (Igor 08.12). Each engine holds its own copy of the models.
 */
export const ENGINES = 1;
