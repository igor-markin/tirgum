// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The translation engine (A1): the Firefox build of bergamot-translator, in a classic Web Worker
// of the offscreen document. Model files come in from the offscreen document as ArrayBuffers.

declare function importScripts(...urls: string[]): void;
declare function loadBergamot(module: Record<string, unknown>): any;

export type WorkerRequest =
  | { id: number; type: 'load'; pair: string; version: string; model: ArrayBuffer; lex: ArrayBuffer; vocab: ArrayBuffer }
  | { id: number; type: 'unload'; pair: string }
  | { id: number; type: 'translate'; source: 'he' | 'en'; texts: string[]; html: boolean };
export type WorkerResponse = { id: number; ok: true; result?: unknown } | { id: number; ok: false; error: string };

importScripts('/engine/bergamot-translator.js');

const ALIGN: Record<string, number> = { model: 256, lex: 64, vocab: 64 };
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

async function load(pair: string, version: string, files: Record<string, ArrayBuffer>) {
  const bg = await engine();
  const mem: Record<string, any> = {};
  for (const t of ['model', 'lex', 'vocab']) {
    mem[t] = new bg.AlignedMemory(files[t].byteLength, ALIGN[t]);
    mem[t].getByteArrayView().set(new Uint8Array(files[t]));
  }
  const vocabs = new bg.AlignedMemoryList();
  vocabs.push_back(mem.vocab);
  models.get(pair)?.model.delete?.();
  models.set(pair, { version, model: new bg.TranslationModel(pair.slice(0, 2), pair.slice(2), yaml(CONFIG), mem.model, mem.lex, vocabs, null) });
}

function translate(source: 'he' | 'en', texts: string[], html: boolean): string[] {
  const enru = models.get('enru');
  const heen = models.get('heen');
  if (!enru || (source === 'he' && !heen)) throw new Error('no-models');
  const input = new bergamot.VectorString();
  const options = new bergamot.VectorResponseOptions();
  for (const t of texts) {
    input.push_back(t);
    options.push_back({ qualityScores: false, alignment: false, html });
  }
  const r = source === 'he'
    ? service.translateViaPivoting(heen!.model, enru.model, input, options)
    : service.translate(enru.model, input, options);
  const out: string[] = [];
  for (let i = 0; i < r.size(); i++) out.push(r.get(i).getTranslatedText());
  input.delete(); options.delete(); r.delete?.();
  return out;
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const q = e.data;
  const reply = (r: { ok: true; result?: unknown } | { ok: false; error: string }) => (self as unknown as Worker).postMessage({ id: q.id, ...r });
  try {
    if (q.type === 'load') {
      await load(q.pair, q.version, { model: q.model, lex: q.lex, vocab: q.vocab });
      reply({ ok: true });
    } else if (q.type === 'unload') {
      models.get(q.pair)?.model.delete?.();
      models.delete(q.pair);
      reply({ ok: true });
    } else {
      await engine();
      reply({ ok: true, result: translate(q.source, q.texts, q.html) });
    }
  } catch (err) {
    reply({ ok: false, error: String((err as Error)?.message ?? err) });
  }
};
