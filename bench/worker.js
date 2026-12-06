/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
// Benchmark worker: loads the pinned engine and two models, translates phrases he→en→ru.
importScripts('/engine/bergamot-translator.js');
const ALIGN = { model: 256, lex: 64, vocab: 64 };
const CONFIG = {
  'beam-size': '1', normalize: '1.0', 'word-penalty': '0', 'max-length-break': '128',
  'mini-batch-words': '1024', workspace: '128', 'max-length-factor': '2.0', 'skip-cost': 'true',
  'cpu-threads': '0', quiet: 'true', 'quiet-translation': 'true', 'gemm-precision': 'int8shiftAlphaAll',
  alignment: 'soft',
};
const yaml = (o) => '\n' + Object.entries(o).map(([k, v]) => `            ${k}: ${v}\n`).join('') + '            ';
const bytes = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.arrayBuffer(); };
let bg, svc, models = {}, log = [];

async function init(files) {
  const t0 = performance.now();
  const wasmBinary = await bytes('/engine/bergamot-translator.wasm');
  bg = await new Promise((res, rej) => {
    const m = loadBergamot({ INITIAL_MEMORY: 41943040, print: (s) => log.push(s), printErr: (s) => log.push('ERR ' + s),
      onAbort: () => rej(new Error('abort')), onRuntimeInitialized: async () => { await Promise.resolve(); res(m); }, wasmBinary });
  });
  const tEngine = performance.now() - t0;
  for (const [pair, f] of Object.entries(files)) {
    const mem = {};
    for (const t of ['model', 'lex', 'vocab']) {
      const b = await bytes(f[t]);
      mem[t] = new bg.AlignedMemory(b.byteLength, ALIGN[t]);
      mem[t].getByteArrayView().set(new Uint8Array(b));
    }
    const vocabs = new bg.AlignedMemoryList(); vocabs.push_back(mem.vocab);
    models[pair] = new bg.TranslationModel(pair.slice(0, 2), pair.slice(2), yaml(CONFIG), mem.model, mem.lex, vocabs, null);
  }
  svc = new bg.BlockingService({ cacheSize: 0 });
  return { engineMs: tEngine, totalMs: performance.now() - t0 };
}

function translate(texts) {
  const v = new bg.VectorString(), o = new bg.VectorResponseOptions();
  for (const t of texts) { v.push_back(t); o.push_back({ qualityScores: false, alignment: false, html: false }); }
  const r = svc.translateViaPivoting(models.heen, models.enru, v, o);
  const out = []; for (let i = 0; i < r.size(); i++) out.push(r.get(i).getTranslatedText());
  return out;
}

onmessage = async (e) => {
  try {
    const { files, phrases } = e.data;
    const load = await init(files);
    translate(['שלום']); // warm-up, not counted
    const single = [];
    for (const p of phrases) { const t = performance.now(); const [ru] = translate([p]); single.push({ ru, ms: performance.now() - t }); }
    const t = performance.now(); const batch = translate(phrases); const batchMs = performance.now() - t;
    postMessage({ ok: true, load, single, batchMs, batchSame: batch.every((x, i) => x === single[i].ru),
      gemm: log.filter((s) => /gemm/i.test(s)).slice(0, 5) });
  } catch (err) { postMessage({ ok: false, error: String((err && err.stack) || err), log: log.slice(-20) }); }
};
