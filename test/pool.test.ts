// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// T1: the engines run side by side, what is on screen goes first, and Stop drops only that tab's
// queued work.

import { describe, expect, it, vi } from 'vitest';
import { Pool, PRIORITY, engineCount } from '../src/offscreen/pool';

/** A worker that never answers: the pool only counts engines here. */
const fakeWorker = () => ({ postMessage: () => {}, onmessage: null }) as unknown as Worker;

function pool(max: number) {
  let made = 0;
  const p = new Pool(() => { made++; return fakeWorker(); }, max);
  return { p, made: () => made };
}

const later = () => new Promise((r) => setTimeout(r, 0));

describe('Pool', () => {
  it('starts an engine only when work waits, up to max', async () => {
    const { p, made } = pool(3);
    expect(made()).toBe(0);
    const hold: (() => void)[] = [];
    const jobs = [0, 1, 2, 3, 4].map(() => p.run(PRIORITY.rest, () => new Promise<void>((r) => hold.push(r))));
    await later();
    expect(made()).toBe(3); // three busy, two queued
    for (let i = 0; i < 5; i++) { hold[i]?.(); await later(); } // queued jobs start as engines free up
    await Promise.all(jobs);
    expect(made()).toBe(3);
  });

  it('runs a selection before the rest of a page', async () => {
    const { p } = pool(1);
    const order: string[] = [];
    let release = () => {};
    const busy = p.run(PRIORITY.rest, () => new Promise<void>((r) => { release = r; }));
    await later();
    const rest = p.run(PRIORITY.rest, async () => { order.push('rest'); });
    const sel = p.run(PRIORITY.selection, async () => { order.push('selection'); });
    const visible = p.run(PRIORITY.visible, async () => { order.push('visible'); });
    release();
    await Promise.all([busy, rest, sel, visible]);
    expect(order).toEqual(['selection', 'visible', 'rest']);
  });

  it('keeps the order of jobs with the same priority', async () => {
    const { p } = pool(1);
    const order: number[] = [];
    let release = () => {};
    const busy = p.run(PRIORITY.visible, () => new Promise<void>((r) => { release = r; }));
    await later();
    const jobs = [1, 2, 3].map((n) => p.run(PRIORITY.visible, async () => { order.push(n); }));
    release();
    await Promise.all([busy, ...jobs]);
    expect(order).toEqual([1, 2, 3]);
  });

  it('cancel drops the queued jobs of one owner only', async () => {
    const { p } = pool(1);
    let release = () => {};
    const busy = p.run(PRIORITY.rest, () => new Promise<void>((r) => { release = r; }), 'a');
    await later();
    const mine = p.run(PRIORITY.rest, async () => 'done', 'a');
    const other = p.run(PRIORITY.rest, async () => 'done', 'b');
    expect(p.cancel('a')).toBe(1);
    await expect(mine).rejects.toThrow('cancelled');
    release();
    await expect(other).resolves.toBe('done');
    await busy;
  });

  it('a failing job frees its engine', async () => {
    const { p, made } = pool(1);
    await expect(p.run(PRIORITY.rest, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(p.run(PRIORITY.rest, async () => 'ok')).resolves.toBe('ok');
    expect(made()).toBe(1);
  });
});

describe('engineCount', () => {
  it('is half the cores, between one and three', () => {
    expect([1, 2, 4, 8, 10, 20].map((n) => engineCount(n))).toEqual([1, 1, 2, 3, 3, 3]);
  });
});
