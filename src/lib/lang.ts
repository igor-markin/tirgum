// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/** Source languages this extension translates to Russian. */
export type Source = 'he' | 'en';

/**
 * Decide the language of a short text by its letters, without any model: Hebrew letters mean
 * Hebrew, Latin letters English, Cyrillic Russian. The script with most letters wins; a text with
 * no letters, or mostly another script, is "other". Hebrew wins over Latin already at 30% of the
 * two (links and e-mails not counted): «Bambu Lab לוגו» as English left the Hebrew untranslated in the
 * Russian (journal of 13.12.2026: 60 lines, «Включить פרסום»), while the Hebrew model passes Latin names through.
 */
export function detectScript(text: string): Source | 'ru' | 'other' {
  let he = 0, en = 0, ru = 0, other = 0;
  for (const ch of text.replace(LINKS, ' ')) {
    if (/[א-תװ-ײיִ-ﭏ]/.test(ch)) he++;
    else if (/[A-Za-z]/.test(ch)) en++;
    else if (/[Ѐ-ӿ]/.test(ch)) ru++;
    else if (/\p{L}/u.test(ch)) other++;
  }
  const best = Math.max(he, en, ru, other);
  if (best === 0) return 'other';
  if (best === he) return 'he';
  if (best === ru) return 'ru';
  if (best === en) return he >= 2 && he >= 0.3 * (he + en) ? 'he' : 'en';
  return 'other';
}

const LINKS = /(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w-]+\.[\w.]+/g;

/**
 * Hebrew points and cantillation marks go before the models: they were trained on text without them, and a pointed
 * text came out «Антр к капустам Эфры» (לְחַץ אֶנְטֵר…, a site's accessibility menu, journal of 13.12.2026).
 */
export function stripPoints(text: string): string {
  return text.replace(/[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7]/g, '');
}

/**
 * Character references in a text that is not HTML (an attribute value): a page that escaped twice shows «&quot;», and the
 * models made «Пор, собитк иКот;» of it (journal of 13.12.2026).
 */
export function decodeEntities(text: string): string {
  return text.replace(/&(quot|amp|apos|lt|gt|nbsp|#39|#34);/gi, (_m, e: string) =>
    ({ quot: '"', amp: '&', apos: "'", lt: '<', gt: '>', nbsp: '\u00a0', '#39': "'", '#34': '"' } as { [k: string]: string })[e.toLowerCase()]);
}

/** Model pairs needed to translate from a source language to Russian. */
export function pairsFor(source: Source): string[] {
  return source === 'he' ? ['heen', 'enru'] : ['enru'];
}

/**
 * Split selected text into pieces for the engine, keeping its layout. A line break after a line
 * that does not end a sentence is where the page wrapped a heading or a sentence: translating
 * such lines one by one breaks the grammar ("Between the information / and the decision."), so
 * they are joined with a space. A line that ends with . ! ? : … stays its own piece, and empty
 * lines separate paragraphs. The engine splits sentences inside a piece itself, as in Firefox.
 * Returns paragraphs, each a list of pieces.
 */
export function toPieces(text: string): string[][] {
  return text
    .split(/\n[ \t]*\n/)
    .map((para) => {
      const pieces: string[] = [];
      let cur = '';
      for (const raw of para.split('\n')) {
        const line = raw.replace(/\s+/g, ' ').trim();
        if (!line) continue;
        cur = cur ? cur + ' ' + line : line;
        if (/[.!?:…]["'»”)\]]*$/.test(cur)) { pieces.push(cur); cur = ''; }
      }
      if (cur) pieces.push(cur);
      return pieces;
    })
    .filter((p) => p.length);
}
