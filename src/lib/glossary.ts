// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Glossary of Israeli government terms (Igor, 07.12: a glossary applied before translation). Since 0.6.0 the terms are
// not kept here: they are read from the dictionary shared with Tirgum for Android and Hebrew Live (src/lib/core, copied from
// igor-markin/tirgum-core by scripts/update-core.sh; one mistake fixed there is fixed in all three apps). The models get many
// of them wrong: תעודת זהות became «Удостоверенная личность», האזור האישי «заблухие». Two ways in,
// both before the engine, both plain code:
// - a text that is a term and nothing else (a menu item, a button, a field's placeholder) gets
//   the Russian from the list, without the engine;
// - inside a sentence, a term with an English hint is replaced by that English. Hebrew → Russian
//   goes through English anyway, and the English → Russian model then puts the term in the right
//   case («Подключиться к личному кабинету», «Connect to the personal account»). Only hints checked on the models are listed: some
//   English words pass through untranslated («Скачать payslip», «Download payslip»), so most terms have none.
// Russian put into Hebrew text, or empty placeholders, came out garbled (07.12), so neither is used.

import { Index, normalize } from './core/tirgum-core';
import tsv from './core/terms.tsv?raw';

const HEB = 'א-ת';
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&');

/**
 * The shared dictionary, for the terms found inside a sentence: only the scopes this app uses there, `whole+hint`
 * and `inline-english`. The `inline-forced` terms (made for speech) are left out, or one of them would hide a hint
 * («האזור האישי» is a term of its own there).
 */
const INDEX = (() => {
  const rows = tsv.split('\n');
  const scope = rows[0].split('\t').indexOf('scope');
  return new Index(rows.filter((r, i) => i === 0 || ['whole+hint', 'inline-english'].includes(r.split('\t')[scope])).join('\n'));
})();

// The terms that are a whole text (scopes `whole`, `whole+hint`) are read from the file here, not from the index: the index
// leaves out a key with a dot or a bracket («ת.ז.»), and a text here may carry the article before the term («האזור אישי»).
const REGISTER_RANK: Record<string, number> = { label: 0, any: 1 };
const WHOLE = new Map<string, string>();
{
  const rows = tsv.split('\n');
  const head = rows[0].split('\t');
  const [ih, ir, is, ig] = ['he', 'ru', 'scope', 'register'].map((c) => head.indexOf(c));
  const rank = new Map<string, number>();
  for (const line of rows.slice(1)) {
    if (!line.trim()) continue;
    const f = line.split('\t');
    if (f[is] !== 'whole' && f[is] !== 'whole+hint') continue;
    const key = normalize(f[ih]).replace(/\s+/g, ' ');
    const r = REGISTER_RANK[f[ig]] ?? 2;
    // one key with several rows: the register «label», then «any», then the others; among equals the first row
    for (const k of key.startsWith('ה') ? [key] : [key, 'ה' + key]) {
      if (!rank.has(k) || r < rank.get(k)!) { rank.set(k, r); WHOLE.set(k, f[ir]); }
    }
  }
}

/** Text a term alone is compared by: no outer spaces, no trailing colon or asterisk, one space. */
const bare = (s: string) => normalize(s).replace(/\s+/g, ' ').trim().replace(/\s*[:*]+$/, '').trim();
/** The colon or asterisk after a term, kept in the Russian: «Дата рождения:» stays a label. */
const tail = (s: string) => (s.replace(/\s+$/, '').match(/[:*]+$/) ?? [''])[0];

const plainText = (s: string) => s.replace(/<[^>]*>/g, '');

/** The Russian for a text that is one glossary term and nothing else, else null. */
export function wholeTerm(text: string): string | null {
  const plain = bare(text.replace(/<[^>]*>/g, ''));
  if (!plain) return null;
  const ru = WHOLE.get(plain);
  if (!ru) return null;
  // keep the page's own tags around the term (a link, bold, an icon before it): the Russian goes
  // where the text was
  if (!/<[^>]*>/.test(text)) return ru + tail(plainText(text));
  const open = text.match(/^\s*((?:<[^/][^>]*>\s*|<\/[^>]+>\s*)*)/)![1];
  const close = text.match(/((?:\s*<[^>]+>)*)\s*$/)![1];
  const inner = text.slice(open.length, text.length - close.length);
  // one run of text inside the tags: a term split over two elements is left to the engine
  return !/</.test(inner) && bare(inner) === plain ? open.trim() + (open.trim() && /<\/?span[^>]*>$/.test(open.trim()) ? ' ' : '') + ru + tail(inner) + close.trim() : null;
}

/** Every form of every term, longest first, as a whole word. */
const ALL_RE = new RegExp(`(^|[^${HEB}])(${[...WHOLE.keys()].sort((a, b) => b.length - a.length).map(escRe).join('|')})(?![${HEB}])`, 'g');

/**
 * A text whose only words are glossary terms, among numbers and signs: «01/01/1980 (גיל: 46.11)».
 * The terms are put in Russian and the rest stays, without the engine: on «(age: 46.11)» it said
 * «(возрок: 46.11)» (ps.btl.gov.il, 08.12). Null when any other word is there.
 */
export function termsAmongNumbers(text: string, html: boolean): string | null {
  const parts = html ? text.split(/(<[^>]*>)/) : [text];
  const words = parts.filter((_, i) => i % 2 === 0).join(' ').replace(/&\w+;/g, ' ');
  if (!/[\u0590-\u05FF]/.test(words) || /\p{L}/u.test(words.replace(ALL_RE, '$1'))) return null;
  return parts.map((part, i) => (i % 2 ? part : part.replace(ALL_RE, (_m, before: string, term: string) => before + WHOLE.get(term)!))).join('');
}

/**
 * Terms with a hint inside a sentence, replaced by English. In HTML only text between tags is
 * touched. A prefix letter stays, joined by a hyphen, as Hebrew writes it before Latin: ל-.
 */
export function withHints(text: string, html: boolean): string {
  const one = (s: string) => {
    if (!/[\u0590-\u05FF]/.test(s)) return s;
    // the reader works on the text without Hebrew points, so its positions differ from ours when there are any
    if (normalize(s).length !== s.length) return s;
    let out = '';
    let at = 0;
    for (const m of INDEX.plan(s, 'label').matches) {
      if (!m.en || (m.scope !== 'whole+hint' && m.scope !== 'inline-english')) continue;
      // a prefix letter stays, joined by a hyphen; the definite article is the English model's to add
      const p = m.pre.replace(/ה$/, '');
      out += s.slice(at, m.s - m.pre.length) + (p ? p + '-' : '') + m.en;
      at = m.e;
    }
    return out + s.slice(at);
  };
  return html ? text.split(/(<[^>]*>)/).map((part, i) => (i % 2 ? part : one(part))).join('') : one(text);
}
