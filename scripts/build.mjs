// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Builds the unpacked extension into dist/extension (or dist/test-extension with --test).
// Pages and the offscreen document are one Vite build; the service worker and each content
// script are built on their own, because Chrome loads them as single files.
//
// --test: models come from a local server (http://127.0.0.1:8765, see e2e/server.mjs), access to
// all sites is granted at install, the shadow DOM is open and the background exposes test hooks.

import { build } from 'vite';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const test = process.argv.includes('--test');
const out = resolve(root, 'dist', test ? 'test-extension' : 'extension');
export const TEST_PORT = 8765;
const RELEASE = 'https://github.com/igor-markin/tirgum-models/releases/download/models-v2/';
const LOCAL = `http://127.0.0.1:${TEST_PORT}/`;

const manifest = JSON.parse(readFileSync(resolve(root, 'models/manifest.json'), 'utf8'));
for (const p of manifest.pairs) for (const f of p.files) {
  delete f.upstream; // where the mirror took the file from: not needed in the package
  if (test) f.url = LOCAL + f.asset;
}

const define = {
  __TEST__: JSON.stringify(test),
  __MODELS_MANIFEST__: JSON.stringify((test ? LOCAL : RELEASE) + 'manifest.json'),
  __BUNDLED_MANIFEST__: JSON.stringify(manifest),
};
const common = { configFile: false, logLevel: 'warn', define, root: resolve(root, 'src') };

rmSync(out, { recursive: true, force: true });

// 1. pages + offscreen document (with the engine worker)
await build({
  ...common,
  base: '/',
  worker: { format: 'iife' },
  build: {
    outDir: out,
    emptyOutDir: false,
    target: 'chrome116',
    modulePreload: false,
    rolldownOptions: {
      input: {
        options: resolve(root, 'src/options/index.html'),
        popup: resolve(root, 'src/popup/index.html'),
        onboarding: resolve(root, 'src/onboarding/index.html'),
        offscreen: resolve(root, 'src/offscreen/offscreen.html'),
      },
    },
  },
});

// 2. service worker and content scripts: one self-contained file each
for (const [name, entry, format] of [
  ['background', 'src/background/main.ts', 'es'],
  ['selection', 'src/content/selection.ts', 'iife'],
  ['result', 'src/content/result.ts', 'iife'],
  ['page', 'src/content/page.ts', 'iife'],
  ['auto', 'src/content/auto.ts', 'iife'],
]) {
  await build({
    ...common,
    build: {
      outDir: out,
      emptyOutDir: false,
      target: 'chrome116',
      copyPublicDir: false,
      lib: { entry: resolve(root, entry), formats: [format], name: 'tirgum_' + name, fileName: () => name + '.js' },
    },
  });
}

// 3. static files: engine, icons, manifest, licences
cpSync(resolve(root, 'engine'), resolve(out, 'engine'), { recursive: true, filter: (p) => !p.endsWith('lock.json') });
cpSync(resolve(root, 'src/icons'), resolve(out, 'icons'), { recursive: true, filter: (p) => !p.endsWith('.svg') });
const ext = JSON.parse(readFileSync(resolve(root, 'src/manifest.json'), 'utf8'));
ext.version = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
if (test) {
  ext.name += ' (test)';
  ext.host_permissions = [LOCAL + '*', '<all_urls>'];
}
writeFileSync(resolve(out, 'manifest.json'), JSON.stringify(ext, null, 2) + '\n');
const fonts = ['ibm-plex-sans', 'ibm-plex-sans-hebrew']
  .map((f) => `\n${'='.repeat(72)}\nIBM Plex (@fontsource/${f}): fonts in assets/*.woff2\nLICENSE\n${'='.repeat(72)}\n` +
    readFileSync(resolve(root, `node_modules/@fontsource/${f}/LICENSE`), 'utf8'))
  .join('');
// the big Hebrew model (OPUS-MT, CC-BY 4.0) is not Mozilla's: its attribution and changes, as CC-BY asks
const bigModel = `\n${'='.repeat(72)}\nHebrew → English big model (downloaded on request, Settings → Языки)\n${'='.repeat(72)}\n` +
  readFileSync(resolve(root, 'models/NOTICE-heen-big.txt'), 'utf8');
writeFileSync(resolve(out, 'NOTICE.txt'),
  `Tirgum ${ext.version}: own code under MPL-2.0 (LICENSE).\n\n` + readFileSync(resolve(root, 'NOTICE'), 'utf8') + fonts + bigModel);
cpSync(resolve(root, 'LICENSE'), resolve(out, 'LICENSE.txt'));
mkdirSync(out, { recursive: true });
console.log('built', out);
