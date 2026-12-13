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

import { formAfter, Index, normalize } from './core/tirgum-core';
import tsv from './core/terms.tsv?raw';

const HEB = 'א-ת';
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&');

/**
 * The shared dictionary, for the terms found inside a sentence. Two indexes of the same file:
 * - the hints: scopes `whole+hint` and `inline-english` only (what 0.6.0 used);
 * - with the forced terms: also the `inline-forced` terms of register `any` (names and the like), which go to the
 *   models as a mark and become their Russian after the translation. The ones made for speech (register `speech`) are
 *   left out: on a page they are everyday words («מרשם» is also "recipe"). A forced term takes part in the longest
 *   match, so it can win over a hint, as the dictionary's rules say.
 */
const ROWS = tsv.split('\n');
const COLS = ROWS[0].split('\t');
const [I_SCOPE, I_REGISTER] = [COLS.indexOf('scope'), COLS.indexOf('register')];
const indexOf = (forced: boolean) => new Index(ROWS.filter((r, i) => {
  if (i === 0) return true;
  const f = r.split('\t');
  return f[I_SCOPE] === 'whole+hint' || f[I_SCOPE] === 'inline-english' || (forced && f[I_SCOPE] === 'inline-forced' && f[I_REGISTER] === 'any');
}).join('\n'));
const HINT_INDEX = indexOf(false);
const FULL_INDEX = indexOf(true);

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

/** A term that went to the models as a mark: its Hebrew (to find it in the dictionary again), whether it stands in quotes. */
export interface Mark { he: string; ru: string; quoted: boolean }

const MARK_BASE = 9301;

/**
 * What goes to the models in place of `text`: terms with a hint become English (a prefix letter stays, joined by a
 * hyphen, as Hebrew writes it before Latin: ל-), and with `forced` the names of the dictionary become a number, the
 * mark, that the models keep as it is; `restoreMarks` puts the Russian in its place afterwards. In HTML only text
 * between tags is touched.
 */
export function prepare(text: string, html: boolean, forced = true): { text: string; marks: Mark[] } {
  const index = forced ? FULL_INDEX : HINT_INDEX;
  const marks: Mark[] = [];
  let seenText = false;
  const one = (s: string) => {
    if (!/[\u0590-\u05FF]/.test(s)) { seenText ||= /\S/.test(s); return s; }
    // the reader works on the text without Hebrew points, so its positions differ from ours when there are any
    if (normalize(s).length !== s.length) { seenText = true; return s; }
    let out = '';
    let at = 0;
    for (const m of withForeign(s, index.plan(s, 'label').matches, forced)) {
      const from = m.s - m.pre.length;
      if (m.scope === 'inline-forced') {
        // a prefix stays in front as its own word, except ה, which goes with the term (tirgum-core spec/PREFIX-MEASUREMENT.md)
        const keep = m.pre.endsWith('ה') ? m.pre.slice(0, -1) : m.pre;
        // a bare mark at the start of a sentence makes the model read the verb after it as a command: in quotes it stays
        // in the past tense (tirgum-core measurement m7)
        const initial = keep === '' && !seenText && !/\S/.test(s.slice(0, from));
        marks.push({ he: m.he, ru: m.ru, quoted: initial });
        const mark = String(MARK_BASE + marks.length - 1);
        out += s.slice(at, from) + (keep ? keep + ' ' : '') + (initial ? `"${mark}"` : mark);
      } else if (m.en && (m.scope === 'whole+hint' || m.scope === 'inline-english')) {
        // the definite article is the English model's to add
        const p = m.pre.replace(/ה$/, '');
        out += s.slice(at, from) + (p ? p + '-' : '') + m.en;
      } else continue;
      at = m.e;
    }
    out += s.slice(at);
    seenText ||= /\S/.test(s);
    return out;
  };
  const done = html ? text.split(/(<[^>]*>)/).map((part, i) => (i % 2 ? part : one(part))).join('') : one(text);
  return { text: done, marks };
}

type Match = ReturnType<Index['plan']>['matches'][number];

/**
 * Latin and Cyrillic words inside Hebrew go to the models as marks too, and come back as they were: as words the models
 * translated them, «Morning» → «Утренняя», «Tomorrowland» → «Завтрака», «Bambu Lab» → «Бамбу Лаборатория», and a Russian
 * label part (Google's «Поделиться объектом "…"») → «Пор, собитк» (journal of 13.12.2026). Runs that overlap a term of the
 * dictionary are left to it.
 */
function withForeign(s: string, matches: Match[], forced: boolean): Match[] {
  if (!forced) return matches;
  const extra: Match[] = [];
  for (const f of s.matchAll(FOREIGN)) {
    const start = f.index!, end = start + f[0].length;
    if (matches.some((m) => m.s - m.pre.length < end && start < m.e)) continue;
    extra.push({ s: start, e: end, pre: '', he: f[0], ru: f[0], en: '', scope: 'inline-forced' } as Match);
  }
  return [...matches, ...extra].sort((x, y) => x.s - y.s);
}

/** A run of Latin or of Cyrillic words (with digits, dots, hyphens and the like inside); a lone letter is not one. */
const FOREIGN = /(?<![\p{L}\p{N}@./:_-])(?:[A-Za-z][A-Za-z0-9&+'’._-]*[A-Za-z0-9]|[\u0400-\u04FF][\u0400-\u04FF0-9'’._-]*[\u0400-\u04FF0-9])(?:[ \u00a0]+(?:[A-Za-z0-9][A-Za-z0-9&+'’._-]*|[\u0400-\u04FF0-9][\u0400-\u04FF0-9'’._-]*))*(?![\p{L}\p{N}@])/gu;

/** Terms with a hint inside a sentence, replaced by English (no marks). */
export function withHints(text: string, html: boolean): string {
  return prepare(text, html, false).text;
}

/**
 * The translation with each mark as the Russian of its term, in the case the word before it asks for («от налоговой»);
 * the quotes put round a mark go. Null when a mark is missing or there twice: the caller then translates the text again
 * without marks.
 */
export function restoreMarks(out: string, marks: Mark[], html: boolean): string | null {
  if (!marks.length) return out;
  const parts = html ? out.split(/(<[^>]*>)/) : [out];
  // «в 9301 году»: the second model reads a mark after «в» as a year; a term is never one, so the word goes (journal of
  // Tirgum 1.0.12, «в Тель-Авиве году»)
  const number = new RegExp('(["«“„”])?(?<![0-9])(' + marks.map((_, i) => MARK_BASE + i).join('|') + ')(?![0-9])(["»”“„])?(?: (?:году|года|г\\.)(?![\\p{L}\\p{N}]))?', 'gu');
  const seen = new Set<number>();
  let plain = '';
  let bad = false;
  const res = parts.map((part, i) => {
    if (html && i % 2) return part;
    const back = part.replace(number, (_m, open: string | undefined, n: string, close: string | undefined, at: number) => {
      const k = Number(n) - MARK_BASE;
      if (seen.has(k)) { bad = true; return _m; }
      seen.add(k);
      const t = FULL_INDEX.termFor(marks[k].he, 'label');
      const ru = t ? formAfter(t, plain + part.slice(0, at)) : marks[k].ru;
      // quotes we put round a mark go; the page's own quotes stay
      return (marks[k].quoted ? '' : (open ?? '')) + (html ? ru.replace(/&/g, '&amp;').replace(/</g, '&lt;') : ru) + (marks[k].quoted ? '' : (close ?? ''));
    });
    plain += back;
    return back;
  });
  return bad || seen.size !== marks.length ? null : res.join('');
}
