// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The offscreen document (A1): keeps the engine worker and the model manager alive while the
// service worker sleeps. It answers only messages the background addresses to it.

import { BUNDLED_MANIFEST, MODELS_MANIFEST_URL, TEST_BUILD } from '../lib/config';
import { detectScript, pairsFor, toPieces } from '../lib/lang';
import type { Request, TranslateResult } from '../lib/messages';
import { MAX_SELECTION } from '../lib/messages';
import { ModelManager, parseManifest } from '../lib/models';
import { openStore } from '../lib/store';
import type { WorkerRequest, WorkerResponse } from '../engine/worker';

const worker = new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'classic' });
let nextId = 1;
const pending = new Map<number, (r: WorkerResponse) => void>();
worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
  pending.get(e.data.id)?.(e.data);
  pending.delete(e.data.id);
};
type Payload = WorkerRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;
function call(req: Payload, transfer: Transferable[] = []): Promise<unknown> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, (r) => (r.ok ? resolve(r.result) : reject(new Error(r.error))));
    worker.postMessage({ ...req, id }, transfer);
  });
}

const loaded = new Map<string, string>(); // pair → version in the worker
const ready = (async () => {
  const store = await openStore();
  const m = new ModelManager(store, MODELS_MANIFEST_URL, (state) => {
    chrome.runtime.sendMessage({ type: 'models:changed', state }).catch(() => {});
  }, undefined, parseManifest(BUNDLED_MANIFEST, TEST_BUILD), TEST_BUILD);
  await m.init();
  return m;
})();

async function ensureLoaded(m: ModelManager, pairs: string[]): Promise<boolean> {
  for (const pair of pairs) {
    const state = m.state().pairs.find((p) => p.pair === pair);
    if (!state?.installedVersion) return false;
    if (loaded.get(pair) === state.installedVersion) continue;
    const f = await m.files(pair);
    if (!f) return false;
    await call({ type: 'load', pair, version: f.version, model: f.model, lex: f.lex, vocab: f.vocab }, [f.model, f.lex, f.vocab]);
    loaded.set(pair, f.version);
  }
  return true;
}

// Translations run one at a time: the engine is single-threaded.
let queue: Promise<unknown> = Promise.resolve();
async function translate(m: ModelManager, text: string): Promise<TranslateResult> {
  const clean = text.trim();
  if (clean.length > MAX_SELECTION) return { ok: false, error: 'too-long' };
  const source = detectScript(clean);
  if (source !== 'he' && source !== 'en') return { ok: false, error: 'unsupported' };
  const run = queue.then(async (): Promise<TranslateResult> => {
    if (!(await ensureLoaded(m, pairsFor(source)))) return { ok: false, error: 'no-models' };
    // all pieces in one batch; wrapped lines are joined first (see toPieces)
    const paras = toPieces(clean);
    const out = (await call({ type: 'translate', source, texts: paras.flat(), html: false })) as string[];
    let at = 0;
    const text = paras.map((p) => p.map(() => out[at++]).join('\n')).join('\n\n');
    return { ok: true, text, source };
  });
  queue = run.catch(() => {});
  try {
    return await run;
  } catch (e) {
    return { ok: false, error: 'engine', detail: String((e as Error).message ?? e) };
  }
}

chrome.runtime.onMessage.addListener((msg: { target?: string } & Request, _sender, sendResponse) => {
  if (msg.target !== 'offscreen') return false;
  (async () => {
    const m = await ready;
    switch (msg.type) {
      case 'translate': return translate(m, msg.text);
      case 'models:get': return m.state();
      case 'models:download':
        for (const p of msg.pairs) void m.download(p).then(() => {
          if (loaded.has(p)) loaded.delete(p); // reload a new version on next use
        });
        return m.state();
      case 'models:cancel': m.cancel(msg.pair); return m.state();
      case 'models:remove':
        await m.remove(msg.pair);
        if (loaded.delete(msg.pair)) await call({ type: 'unload', pair: msg.pair });
        return m.state();
      case 'models:refresh': await m.refreshManifest(); return m.state();
      default: return null;
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: 'engine', detail: String(e) }));
  return true;
});
