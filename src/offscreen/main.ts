// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The offscreen document (A1): keeps the engines and the model manager alive while the service
// worker sleeps. It answers only messages the background addresses to it.

import { BUNDLED_MANIFEST, MODELS_MANIFEST_URL, TEST_BUILD } from '../lib/config';
import { decodeEntities, detectScript, pairsFor, stripPoints, toPieces, type Source } from '../lib/lang';
import { prepare, restoreMarks, termsAmongNumbers, wholeTerm } from '../lib/glossary';
import { nothingToTranslate, protect } from '../lib/keep';
import type { BatchResult, Request, TranslateResult } from '../lib/messages';
import { MAX_SELECTION } from '../lib/messages';
import { ModelManager, parseManifest } from '../lib/models';
import { openStore } from '../lib/store';
import { pageOf, record, type NewEntry } from '../lib/journal';
import type { Translated } from '../engine/worker';
import { ENGINES, Engine, Pool, PRIORITY } from './pool';

const makeWorker = () => new Worker(new URL('../engine/worker.ts', import.meta.url), { type: 'classic' });
const pool = new Pool(makeWorker, ENGINES);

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
  // a model in it was updated or removed: start afresh (a model loaded after another was deleted
  // hit «memory access out of bounds», 08.12)
  if (e.stale) e.restart();
  for (const pair of pairs) {
    const state = m.state().pairs.find((p) => p.pair === pair);
    if (!state?.installedVersion) return false;
    if (e.loaded.get(pair) === state.installedVersion) continue;
    const f = await m.files(pair);
    if (!f) return false;
    const bufs = Object.values(f.files) as ArrayBuffer[];
    await e.call({ type: 'load', pair, version: f.version, files: f.files as Record<string, ArrayBuffer>, config: f.config }, bufs);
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

/** Igor 08.12: keep what was translated, per site; a failure to write never stops a translation. */
function journal(url: string | undefined, entries: Omit<NewEntry, 'site' | 'page'>[]): void {
  const at = pageOf(url);
  if (!at || !entries.length) return;
  record(entries.map((e) => ({ ...e, ...at }))).catch((e) => console.warn('tirgum journal', e));
}

/** F11, F12: a selection, as plain text. */
async function translate(m: ModelManager, q: Extract<Request, { type: 'translate' }>): Promise<TranslateResult> {
  const { text } = q;
  const clean = stripPoints(text.trim());
  if (clean.length > MAX_SELECTION) return { ok: false, error: 'too-long' };
  const source = detectScript(clean);
  if (source !== 'he' && source !== 'en') return { ok: false, error: 'unsupported' };
  try {
    // all pieces in one batch; wrapped lines are joined first (see toPieces)
    const alone = source === 'he' ? wholeTerm(clean) : null;
    if (alone) return { ok: true, text: alone, source };
    const steps = !!q.journal && source === 'he';
    // the names of the dictionary go to the models as marks; one lost on the way: the text is translated again without them
    const run = (pieces: string[][]) => onEngine(m, source, PRIORITY.selection, undefined,
      (e) => e.call({ type: 'translate', source, texts: pieces.flat(), html: false, steps }) as Promise<Translated>);
    const join = (pieces: string[][], out: string[]) => { let at = 0; return pieces.map((p) => p.map(() => out[at++]).join('\n')).join('\n\n'); };
    let prep = source === 'he' ? prepare(clean, false) : { text: clean, marks: [] };
    let paras = toPieces(prep.text);
    let r = await run(paras);
    let text = restoreMarks(join(paras, r.texts), prep.marks, false);
    if (text === null) {
      prep = prepare(clean, false, false);
      paras = toPieces(prep.text);
      r = await run(paras);
      text = join(paras, r.texts);
    }
    const out = r.texts;
    if (q.journal) {
      // with marks the Russian is whole only after the pieces are joined: one entry for the selection
      journal(q.url, prep.marks.length
        ? [{ source, kind: 'selection' as const, html: false, src: clean, ru: text, en: r.en?.join('\n') }]
        : paras.flat().map((src, i) => ({
          source, kind: 'selection' as const, html: false, src, ru: out[i],
          ...(source === 'he' ? { en: r.en?.[i] } : {}),
        })));
    }
    return { ok: true, text, source };
  } catch (e) {
    const f = failure(e);
    return f.error === 'cancelled' ? { ok: false, error: 'engine' } : f;
  }
}

/** F1–F10: a batch of page units (HTML) or attributes (text) from one tab. */
async function batch(m: ModelManager, q: Extract<Request, { type: 'page:batch' }>, owner: string): Promise<BatchResult> {
  try {
    // the glossary first (Hebrew only): a term alone needs no engine, a term in a sentence gets a hint
    // and a text with no words (an e-mail address, a number) stays as it is
    // what the models read: attribute values without «&quot;», Hebrew without points (see lang.ts)
    const input = q.texts.map((t) => { const x = q.html ? t : decodeEntities(t); return q.source === 'he' ? stripPoints(x) : x; });
    const whole = input.map((t) => (q.source !== 'he' ? null : wholeTerm(t) ?? termsAmongNumbers(t, q.html) ?? (q.html && nothingToTranslate(t) ? t : null)));
    const kept = input.filter((_, i) => whole[i] === null).map((t) => (q.html ? protect(t) : { html: t, restore: (o: string) => o }));
    const prepared = kept.map((k) => (q.source === 'he' ? prepare(k.html, q.html) : { text: k.html, marks: [] }));
    const steps = !!q.journal && q.source === 'he';
    const run = (texts: string[]) => onEngine(m, q.source, q.visible ? PRIORITY.visible : PRIORITY.rest, owner,
      (e) => e.call({ type: 'translate', source: q.source, texts, html: q.html, steps }) as Promise<Translated>);
    const r: Translated = prepared.length ? await run(prepared.map((p) => p.text)) : { texts: [] };
    const out = [...r.texts];
    const en = r.en ? [...r.en] : undefined;
    // the names of the dictionary go to the models as marks; a text that lost one is translated again without them
    const back = out.map((o, i) => restoreMarks(o, prepared[i].marks, q.html));
    const lost = back.flatMap((b, i) => (b === null ? [i] : []));
    if (lost.length) {
      const again = await run(lost.map((i) => prepare(kept[i].html, q.html, false).text));
      lost.forEach((i, k) => { back[i] = again.texts[k]; if (en && again.en) en[i] = again.en[k]; });
    }
    let at = 0;
    const texts = whole.map((w) => w ?? (at++, kept[at - 1].restore(back[at - 1]!)));
    if (q.journal) {
      // what went to the engine, before the glossary hints, and what the page got back
      const sent = q.texts.filter((_, i) => whole[i] === null);
      const got = texts.filter((_, i) => whole[i] === null);
      journal(q.url, sent.map((src, i) => ({
        source: q.source, kind: q.html ? 'page' as const : 'attr' as const, html: q.html, src, ru: got[i],
        ...(q.source === 'he' ? { en: en ? kept[i].restore(en[i]) : undefined } : {}),
      })));
    }
    return { ok: true, texts };
  } catch (e) {
    return failure(e);
  }
}

chrome.runtime.onMessage.addListener((msg: { target?: string; tabId?: number } & Request, _sender, sendResponse) => {
  if (msg.target !== 'offscreen') return false;
  (async () => {
    const m = await ready;
    switch (msg.type) {
      case 'translate': return translate(m, msg);
      case 'page:batch': return batch(m, msg, `${msg.tabId}:${msg.session}`);
      case 'page:cancel': return pool.cancel(`${msg.tabId}:${msg.session}`);
      case 'models:get': return m.state();
      case 'models:download':
        for (const p of msg.pairs) void m.download(p).then(() => {
          for (const e of pool.all()) if (e.loaded.has(p)) e.stale = true; // the new version on next use
        });
        return m.state();
      case 'models:cancel': m.cancel(msg.pair); return m.state();
      case 'models:remove':
        await m.remove(msg.pair);
        // engines with it start afresh on their next job (restarting a busy one would lose its work)
        for (const e of pool.all()) if (e.loaded.has(msg.pair)) e.stale = true;
        return m.state();
      case 'models:refresh': await m.refreshManifest(); return m.state();
      // test builds: speed and memory measurements
      case 'engines:set':
        pool.max = Math.max(1, msg.count);
        if (msg.idleMs !== undefined) pool.idleMs = msg.idleMs;
        return pool.max;
      case 'engines:stats': return Promise.all(pool.all().map((e) => e.call({ type: 'stats' })));
      default: return null;
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, error: 'engine', detail: String(e) }));
  return true;
});
