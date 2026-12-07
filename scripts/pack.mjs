// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The ZIP for the Chrome Web Store: builds dist/extension (the real build, models from the GitHub
// release) and packs it into dist/tirgum-<version>.zip, manifest.json at the root of the archive.
// The store refuses a version it already has: raise it in package.json and src/manifest.json first.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const src = JSON.parse(readFileSync(resolve(root, 'src/manifest.json'), 'utf8'));
if (pkg.version !== src.version) throw new Error(`version: package.json ${pkg.version}, src/manifest.json ${src.version}`);

execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' });
const dir = resolve(root, 'dist/extension');
const built = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8'));
if (built.version !== pkg.version) throw new Error(`built manifest has version ${built.version}`);
// the test build gets its models from the local test server: never pack that one
for (const f of readdirSync(dir, { recursive: true })) {
  if (String(f).endsWith('.js') && readFileSync(resolve(dir, String(f)), 'utf8').includes('127.0.0.1')) throw new Error(`test build: ${f}`);
}
const zip = resolve(root, `dist/tirgum-${pkg.version}.zip`);
rmSync(zip, { force: true });
execFileSync('zip', ['-r', '-X', '-q', zip, '.', '-x', '.*', '*/.*'], { cwd: dir, stdio: 'inherit' });
console.log(zip);
