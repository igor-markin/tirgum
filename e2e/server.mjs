// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Local stand-in for GitHub Releases and for web pages in the end-to-end tests.
//   /manifest.json, /<asset>   the model release (files from MODELS_DIR), URLs rewritten to here
//   /pages/<file>              test pages from e2e/pages
//   /__log                     GET: requests since the last reset, then reset
//   /__mode?corrupt=<asset>    corrupt one asset (empty value: none); &offline=1 answers 503
// The big Hebrew model (239 MB) is served from BIG_DIR when set (speed measurements); otherwise the
// served manifest offers a stand-in for it: Mozilla's tiny he→en files laid out as OPUS-MT big comes
// (no lex, a source and a target vocab, its own engine settings).
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const PORT = 8765;
const root = resolve(import.meta.dirname, '..');

export function startServer(modelsDir = process.env.MODELS_DIR ?? resolve(root, '.models')) {
  if (!modelsDir || !existsSync(resolve(modelsDir, 'heen-1.0-vocab.heen.spm'))) {
    throw new Error(`no model files in ${modelsDir}: run scripts/fetch-models.sh or set MODELS_DIR`);
  }
  const manifest = JSON.parse(readFileSync(resolve(root, 'models/manifest.json'), 'utf8'));
  const tiny = manifest.pairs.find((p) => p.from === 'he' && p.to === 'en' && p.ship && !p.variant);
  const of = (t) => tiny.files.find((f) => f.type === t);
  const alias = {};
  const real = manifest.pairs.find((p) => p.variant === 'big');
  const bigDir = process.env.BIG_DIR;
  if (bigDir && real.files.every((f) => existsSync(resolve(bigDir, f.asset)))) {
    for (const f of real.files) alias[f.asset] = resolve(bigDir, f.asset);
  } else {
    manifest.pairs = manifest.pairs.filter((p) => p !== real);
    manifest.pairs.push(standIn());
  }
  function standIn() { return {
    from: 'he', to: 'en', version: '9.0', ship: true, license: 'CC-BY-4.0', variant: 'big',
    config: { 'gemm-precision': 'int8shiftAlphaAll', 'max-length-factor': '3.0' },
    files: [['model', of('model')], ['srcvocab', of('vocab')], ['trgvocab', of('vocab')]].map(([type, f]) => {
      const asset = `heen-big-9.0-${type}.bin`;
      alias[asset] = f.asset;
      return { ...f, type, name: `${type}.bin`, asset };
    }),
  }; }
  for (const p of manifest.pairs) for (const f of p.files) f.url = `http://127.0.0.1:${PORT}/${f.asset}`;
  let log = [];
  let corrupt = '';
  let offline = false;
  const server = createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const name = decodeURIComponent(url.pathname.slice(1));
    if (name === '__log') {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(log));
      log = [];
      return;
    }
    if (name === '__mode') {
      corrupt = url.searchParams.get('corrupt') ?? '';
      offline = url.searchParams.get('offline') === '1';
      return res.end('ok');
    }
    log.push(name);
    if (name.startsWith('pages/')) {
      const file = resolve(root, 'e2e', name);
      if (!file.startsWith(resolve(root, 'e2e/pages')) || !existsSync(file)) { res.statusCode = 404; return res.end(); }
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.end(readFileSync(file));
    }
    if (offline) { res.statusCode = 503; return res.end(); }
    if (name === 'manifest.json') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify(manifest));
    }
    const known = manifest.pairs.some((p) => p.files.some((f) => f.asset === name));
    if (!known) { res.statusCode = 404; return res.end(); }
    let body = readFileSync(resolve(modelsDir, alias[name] ?? name));
    if (corrupt === name) { body = Buffer.from(body); body[100] ^= 0xff; }
    res.setHeader('content-length', body.length);
    res.end(body);
  });
  return new Promise((ok) => server.listen(PORT, '127.0.0.1', () => ok(server)));
}
