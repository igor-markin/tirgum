// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Text the models must not touch. An e-mail address came out as «9588604 .GMAIL.COM»
// (ps.btl.gov.il, 08.12): addresses and links go to the engine as an empty placeholder tag, which
// it keeps in place like an image, and come back as they were.

const KEEP = /\w[\w.+-]*@[\w-]+(?:\.[\w-]+)+|https?:\/\/[^\s<>"]+|www\.[\w-]+(?:\.[\w-]+)+[^\s<>"]*/g;

/**
 * Put placeholders for addresses into HTML (text between tags only), and a function that puts them
 * back into the translation. One the engine dropped is added at the end, so no address is lost.
 */
export function protect(html: string): { html: string; restore: (out: string) => string } {
  const kept: string[] = [];
  const marked = html.split(/(<[^>]*>)/).map((part, i) => (i % 2 ? part : part.replace(KEEP, (m) => {
    // a full stop or comma after an address ends the sentence, not the address
    const tail = m.match(/[.,;:!?)]+$/)?.[0] ?? '';
    kept.push(m.slice(0, m.length - tail.length));
    return `<span data-k="${kept.length - 1}"></span>${tail}`;
  }))).join('');
  if (!kept.length) return { html, restore: (out) => out };
  return {
    html: marked,
    restore: (out) => {
      const seen = new Set<number>();
      let back = out.replace(/<span data-k="(\d+)"><\/span>/g, (_m, n: string) => {
        const k = Number(n);
        if (seen.has(k) || kept[k] === undefined) return '';
        seen.add(k);
        return kept[k]; // already HTML: it was cut out of the page's HTML
      });
      kept.forEach((k, i) => { if (!seen.has(i)) back += ' ' + k; });
      return back;
    },
  };
}

/** HTML with no words to translate: only numbers, dates, addresses and links. Left as it is. */
export const nothingToTranslate = (html: string): boolean => !/\p{L}/u.test(html.replace(/<[^>]*>/g, '').replace(/&\w+;/g, '').replace(KEEP, ''));
