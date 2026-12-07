// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The offscreen document (A1): keeps the engines and the model manager alive while the service
// worker sleeps. It answers only messages the background addresses to it.

import { BUNDLED_MANIFEST, MODELS_MANIFEST_URL, TEST_BUILD } from '../lib/config';
import { detectScript, pairsFor, toPieces, type Source } from '../lib/lang';
import { wholeTerm, withHints } from '../lib/glossary';
import type { BatchResult, Request, TranslateResult } from '../lib/messages';
import { MAX_SELECTION } from '../lib/messages';
import { ModelManager, parseManifest } from '../lib/models';
import { openStore } from '../lib/store';
import { Engine, Pool, PRIORITY, engineCount } from './pool';

const makeWorker = () => new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'classic' });
const pool = new Pool(makeWorker, engineCount());

const ready = (async () => {
  const store = await openStore();
  const m = new ModelManager(store, MODELS_MANIFEST_URL, (state) => {
    chrome.runtime.sendMessage({ type: 'models:changed', state }).catch(() => {});
  }, undefined, parseManifest(BUNDLED_MANIFEST, TEST_BUILD), TEST_BUILD);
  await m.init();
  return m;
})();

/** Load the pairs into one engine, unless it already has the installed version. */
async function ensureLoaded(m: ModelManager, e: Engine, pairs: string[]): Promise<boolean> {
  for (const pair of pairs) {
    const state = m.state().pairs.find((p) => p.pair === pair);
    if (!state?.installedVersion) return false;
    if (e.loaded.get(pair) === state.installedVersion) continue;
    const f = await m.files(pair);
    if (!f) return false;
    await e.call({ type: 'load', pair, version: f.version, model: f.model, lex: f.lex, vocab: f.vocab }, [f.model, f.lex, f.vocab]);
    e.loaded.set(pair, f.version);
  }
  return true;
}

class NoModels extends Error {}

function onEngine<T>(m: ModelManager, source: Source, priority: number, owner: string | undefined,
  work: (e: Engine) => Promise<T>): Promise<T> {
  return pool.run(priority, async (e) => {
    if (!(await ensureLoaded(m, e, pairsFor(source)))) throw new NoModels();
    return work(e);
  }, owner);
}

const failure = (e: unknown) => e instanceof NoModels
  ? { ok: false as const, error: 'no-models' as const }
  : (e as Error)?.message === 'cancelled'
    ? { ok: false as const, error: 'cancelled' as const }
    : { ok: false as const, error: 'engine' as const, detail: String((e as Error)?.message ?? e) };

/** F11, F12: a selection, as plain text. */
async function translate(m: ModelManager, text: string): Promise<TranslateResult> {
  const clean = text.trim();
  if (clean.length > MAX_SELECTION) return { ok: false, error: 'too-long' };
  const source = detectScript(clean);
  if (source !== 'he' && source !== 'en') return { ok: false, error: 'unsupported' };
  try {
    // all pieces in one batch; wrapped lines are joined first (see toPieces)
    const alone = source === 'he' ? wholeTerm(clean) : null;
    if (alone) return { ok: true, text: alone, source };
    const paras = toPieces(source === 'he' ? withHints(clean, false) : clean);
    const out = await onEngine(m, source, PRIORITY.selection, undefined,
      (e) => e.call({ type: 'translate', source, texts: paras.flat(), html: false }) as Promise<string[]>);
    let at = 0;
    return { ok: true, text: paras.map((p) => p.map(() => out[at++]).join('\n')).join('\n\n'), source };
  } catch (e) {
    const f = failure(e);
    return f.error === 'cancelled' ? { ok: false, error: 'engine' } : f;
  }
}

/** F1–F10: a batch of page units (HTML) or attributes (text) from one tab. */
async function batch(m: ModelManager, q: Extract<Request, { type: 'page:batch' }>, owner: string): Promise<BatchResult> {
  try {
    // the glossary first (Hebrew only): a term alone needs no engine, a term in a sentence gets a hint
    const whole = q.texts.map((t) => (q.source === 'he' ? wholeTerm(t) : null));
    const rest = q.texts.filter((_, i) => whole[i] === null).map((t) => (q.source === 'he' ? withHints(t, q.html) : t));
    const out = rest.length ? await onEngine(m, q.source, q.visible ? PRIORITY.visible : PRIORITY.rest, owner,
      (e) => e.call({ type: 'translate', source: q.source, texts: rest, html: q.html }) as Promise<string[]>) : [];
    let at = 0;
    return { ok: true, texts: whole.map((w) => w ?? out[at++]) };
  } catch (e) {
    return failure(e);
  }
}

chrome.runtime.onMessage.addListener((msg: { target?: string; tabId?: number } & Request, _sender, sendResponse) => {
  if (msg.target !== 'offscreen') return false;
  (async () => {
    const m = await ready;
    switch (msg.type) {
      case 'translate': return translate(m, msg.text);
      case 'page:batch': return batch(m, msg, `${msg.tabId}:${msg.session}`);
      case 'page:cancel': return pool.cancel(`${msg.tabId}:${msg.session}`);
      case 'models:get': return m.state();
      case 'models:download':
        for (const p of msg.pairs) void m.download(p).then(() => {
          for (const e of pool.all()) e.loaded.delete(p); // reload a new version on next use
        });
        return m.state();
      case 'models:cancel': m.cancel(msg.pair); return m.state();
      case 'models:remove':
        await m.remove(msg.pair);
        for (const e of pool.all()) if (e.loaded.delete(msg.pair)) await e.call({ type: 'unload', pair: msg.pair });
        return m.state();
      case 'models:refresh': await m.refreshManifest(); return m.state();
      case 'engines:set': pool.max = Math.max(1, msg.count); return pool.max; // test builds: speed measurements
      default: return null;
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: 'engine', detail: String(e) }));
  return true;
});
