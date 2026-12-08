// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// P1/T4: the built package may name only these addresses. Any other URL in its code fails the
// build, so an analytics call or a third-party fetch cannot slip in unnoticed.
// node scripts/check-network.mjs [dist/extension]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ALLOWED = [
  /^https:\/\/github\.com\/igor-markin\/tirgum-models\/releases\/download\/[\w.-]+\/[\w.-]+$/, // models
  /^https:\/\/github\.com\/igor-markin\/tirgum-models\/releases$/, // link on «О программе» (About)
  /^https:\/\/github\.com\/igor-markin\/tirgum$/, // link: our sources
  /^https:\/\/github\.com\/igor-markin\/tirgum\/issues$/, // link: report a problem
  /^https:\/\/github\.com\/igor-markin$/, // link: the developer
  /^https:\/\/github\.com\/mozilla\/translations$/, // link: engine sources
  /^https:\/\/(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com)\/$/, // permission patterns
  /^http:\/\/mozilla\.org\/MPL\/2\.0\/$/, // licence header
];

const dir = resolve(process.argv[2] ?? 'dist/extension');
const bad = [];
function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|html|css|json)$/.test(n)) {
      for (const m of readFileSync(p, 'utf8').matchAll(/https?:\/\/[A-Za-z0-9._~%/-]*[A-Za-z0-9_/-]/g)) {
        if (!ALLOWED.some((r) => r.test(m[0]))) bad.push(`${p.slice(dir.length + 1)}: ${m[0]}`);
      }
    }
  }
}
walk(dir);
if (bad.length) {
  console.error('Addresses not on the P1 list:\n' + bad.join('\n'));
  process.exit(1);
}
console.log('P1: only allowed addresses in', dir);
