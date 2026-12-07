// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The font of the Russian text on a page. Russian keeps the page's own font when that font is
// sans serif: it looks native to the site. Serif fonts never show (Igor, 07.12: "Шрифты с
// засечками никогда не использовать"). Many Hebrew site fonts (Heebo, Assistant, Alef…) have no
// Cyrillic: Chrome then draws Russian letters with its default font, Times. So a page's list
// loses its serif fonts and always ends with a sans list: letters the page font lacks fall
// through to it, never to Times.

/** System sans serif fonts with good Cyrillic: SF on macOS, Segoe UI on Windows, Roboto on Android. */
export const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif';

/** Generic families that end a list: the browser never goes past them. */
const SANS_GENERIC = new Set(['sans-serif', 'system-ui', 'ui-sans-serif', '-apple-system', 'blinkmacsystemfont', 'monospace', 'ui-monospace']);
/** Generic families that are serif or may be: dropped. */
const DROP_GENERIC = new Set(['serif', 'ui-serif', 'cursive', 'fantasy', 'math', 'fangsong']);

/** Serif fonts by name, Latin and Hebrew, besides any name with "serif" but not "sans". */
const SERIF = new RegExp('^(' + [
  'times', 'times new roman', 'tinos', 'georgia', 'cambria', 'constantia', 'garamond', 'eb garamond',
  'book antiqua', 'palatino', 'palatino linotype', 'baskerville', 'libre baskerville', 'didot',
  'bodoni.*', 'charter', 'iowan old style', 'hoefler text', 'new york', 'century.*', 'bookman.*',
  'merriweather', 'lora', 'playfair.*', 'cormorant.*', 'crimson.*', 'spectral', 'alegreya', 'domine',
  'arvo', 'roboto slab', 'bitter', 'courier', 'courier new', 'cousine', 'nimbus roman.*',
  // Hebrew
  'david', 'david libre', 'david clm', 'frank ?ruehl.*', 'frank ruhl libre', 'narkisim.*', 'narkis.*',
  'hadassah.*', 'taamey .*', 'ezra sil.*', 'sbl hebrew', 'shofar', 'keter.*', 'suez one', 'bona nova',
  'bellefair', 'guttman.*', 'mekorot.*', 'aharoni clm',
].join('|') + ')$', 'i');

function serif(name: string): boolean {
  const n = name.toLowerCase();
  return DROP_GENERIC.has(n) || (/serif/.test(n) && !/sans/.test(n)) || SERIF.test(n);
}

/** Split a computed font-family into names, without quotes. */
export function families(value: string): string[] {
  const out: string[] = [];
  for (const m of value.matchAll(/\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^,]+))\s*(?:,|$)/g)) {
    const name = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (name) out.push(name);
  }
  return out;
}

const quote = (n: string) => (/^[a-z-]+$/i.test(n) ? n : `"${n.replace(/"/g, '\\"')}"`);

/**
 * The font-family for Russian text where the page uses `computed`, or null when it is fine as
 * it is: no serif in it, and it ends in a sans serif generic family.
 */
export function russianFont(computed: string): string | null {
  const all = families(computed);
  const keep: string[] = [];
  let dropped = false;
  for (const f of all) {
    if (serif(f)) { dropped = true; continue; }
    keep.push(f);
    if (SANS_GENERIC.has(f.toLowerCase())) break; // nothing after it is ever used
  }
  const endsSans = keep.length > 0 && SANS_GENERIC.has(keep[keep.length - 1].toLowerCase());
  if (endsSans && !dropped) return null;
  return [...keep.map(quote), ...(endsSans ? [] : [SANS])].join(', ');
}
