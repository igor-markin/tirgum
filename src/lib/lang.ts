// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/** Source languages this extension translates to Russian. */
export type Source = 'he' | 'en';

/**
 * Decide the language of a short text by its letters, without any model: Hebrew letters mean
 * Hebrew, Latin letters English, Cyrillic Russian. The script with most letters wins; a text with
 * no letters, or mostly another script, is "other".
 */
export function detectScript(text: string): Source | 'ru' | 'other' {
  let he = 0, en = 0, ru = 0, other = 0;
  for (const ch of text) {
    if (/[א-תװ-ײיִ-ﭏ]/.test(ch)) he++;
    else if (/[A-Za-z]/.test(ch)) en++;
    else if (/[Ѐ-ӿ]/.test(ch)) ru++;
    else if (/\p{L}/u.test(ch)) other++;
  }
  const best = Math.max(he, en, ru, other);
  if (best === 0) return 'other';
  if (best === he) return 'he';
  if (best === ru) return 'ru';
  if (best === en) return 'en';
  return 'other';
}

/** Model pairs needed to translate from a source language to Russian. */
export function pairsFor(source: Source): string[] {
  return source === 'he' ? ['heen', 'enru'] : ['enru'];
}
