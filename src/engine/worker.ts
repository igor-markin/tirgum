// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The translation engine (A1): the Firefox build of bergamot-translator, in a classic Web Worker
// of the offscreen document. Model files come in from the offscreen document as ArrayBuffers.

declare function importScripts(...urls: string[]): void;
declare function loadBergamot(module: Record<string, unknown>): any;

export type WorkerRequest =
  | { id: number; type: 'load'; pair: string; version: string; files: Record<string, ArrayBuffer>; config?: Record<string, string> }
  | { id: number; type: 'unload'; pair: string }
  /** the engine's WebAssembly memory in bytes (it only grows) and the models in it */
  | { id: number; type: 'stats' }
  /** heen: which Hebrew → English model ("heen" Mozilla's tiny, "heen-big" OPUS-MT big) */
  /** steps: Hebrew in two steps, to give back the English too (the journal); else one pivoted call */
  | { id: number; type: 'translate'; source: 'he' | 'en'; heen?: string; texts: string[]; html: boolean; steps?: boolean };
/** What a translation gives back: the Russian, and with steps the English of each Hebrew text. */
export interface Translated { texts: string[]; en?: string[] }
export type WorkerResponse = { id: number; ok: true; result?: unknown } | { id: number; ok: false; error: string };

importScripts('/engine/bergamot-translator.js');

const ALIGN: Record<string, number> = { model: 256, lex: 64, vocab: 64, srcvocab: 64, trgvocab: 64 };
// The settings Firefox uses for these models (int8 with alphas, greedy search).
const CONFIG: Record<string, string> = {
  'beam-size': '1', normalize: '1.0', 'word-penalty': '0', 'max-length-break': '128',
  'mini-batch-words': '1024', workspace: '128', 'max-length-factor': '2.0', 'skip-cost': 'true',
  'cpu-threads': '0', quiet: 'true', 'quiet-translation': 'true', 'gemm-precision': 'int8shiftAlphaAll',
  alignment: 'soft',
};
const yaml = (o: Record<string, string>) =>
  '\n' + Object.entries(o).map(([k, v]) => `            ${k}: ${v}\n`).join('') + '            ';

let bergamot: any = null;
let service: any = null;
const models = new Map<string, { version: string; model: any }>();

async function engine(): Promise<any> {
  if (bergamot) return bergamot;
  const wasmBinary = await (await fetch('/engine/bergamot-translator.wasm')).arrayBuffer();
  bergamot = await new Promise((resolve, reject) => {
    const m = loadBergamot({
      INITIAL_MEMORY: 41943040,
      print: () => {},
      printErr: () => {},
      onAbort: () => reject(new Error('engine aborted')),
      onRuntimeInitialized: async () => { await Promise.resolve(); resolve(m); },
      wasmBinary,
    });
  });
  service = new bergamot.BlockingService({ cacheSize: 0 });
  return bergamot;
}

/**
 * A model from its files: the shortlist (lex) may be missing, the vocab is one shared file or a
 * source and a target one (OPUS-MT). `config` overrides Firefox's settings for this model.
 */
async function load(pair: string, version: string, files: Record<string, ArrayBuffer>, config?: Record<string, string>) {
  const bg = await engine();
  const mem: Record<string, any> = {};
  for (const [t, buf] of Object.entries(files)) {
    mem[t] = new bg.AlignedMemory(buf.byteLength, ALIGN[t] ?? 64);
    mem[t].getByteArrayView().set(new Uint8Array(buf));
  }
  const vocabs = new bg.AlignedMemoryList();
  if (mem.vocab) vocabs.push_back(mem.vocab);
  else { vocabs.push_back(mem.srcvocab); vocabs.push_back(mem.trgvocab); }
  models.get(pair)?.model.delete?.();
  const [from, to] = [pair.slice(0, 2), pair.slice(2, 4)];
  models.set(pair, { version, model: new bg.TranslationModel(from, to, yaml({ ...CONFIG, ...(config ?? {}) }), mem.model, mem.lex ?? null, vocabs, null) });
}

/** One call of the engine: one model, or two through the English pivot. */
function run(texts: string[], html: boolean, model: any, second?: any): string[] {
  const input = new bergamot.VectorString();
  const options = new bergamot.VectorResponseOptions();
  for (const t of texts) {
    input.push_back(t);
    options.push_back({ qualityScores: false, alignment: false, html });
  }
  const r = second ? service.translateViaPivoting(model, second, input, options) : service.translate(model, input, options);
  const out: string[] = [];
  for (let i = 0; i < r.size(); i++) out.push(r.get(i).getTranslatedText());
  input.delete(); options.delete(); r.delete?.();
  return out;
}

function translate(source: 'he' | 'en', texts: string[], html: boolean, heenPair = 'heen', steps = false): Translated {
  const enru = models.get('enru');
  const heen = models.get(heenPair);
  if (!enru || (source === 'he' && !heen)) throw new Error('no-models');
  if (source === 'en') return { texts: run(texts, html, enru.model) };
  if (!steps) return { texts: run(texts, html, heen!.model, enru.model) };
  // the same two models one after the other: the English is kept for the journal
  const en = run(texts, html, heen!.model);
  return { texts: run(en, html, enru.model), en };
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const q = e.data;
  const reply = (r: { ok: true; result?: unknown } | { ok: false; error: string }) => (self as unknown as Worker).postMessage({ id: q.id, ...r });
  try {
    if (q.type === 'load') {
      await load(q.pair, q.version, q.files, q.config);
      reply({ ok: true });
    } else if (q.type === 'stats') {
      reply({ ok: true, result: { heap: bergamot ? bergamot.HEAP8.buffer.byteLength : 0, models: [...models.keys()] } });
    } else if (q.type === 'unload') {
      models.get(q.pair)?.model.delete?.();
      models.delete(q.pair);
      reply({ ok: true });
    } else {
      await engine();
      reply({ ok: true, result: translate(q.source, q.texts, q.html, q.heen, q.steps) });
    }
  } catch (err) {
    reply({ ok: false, error: String((err as Error)?.message ?? err) });
  }
};
