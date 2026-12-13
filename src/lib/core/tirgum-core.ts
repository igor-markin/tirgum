// Dictionary term matching, version 1. The definition is spec/MATCHING.md; Kotlin does the same in kotlin/.
// Only syntax that Node can run by stripping types is used.

export interface Term { he: string; ru: string; en: string; scope: string; register: string; prefix: boolean; forms: string[]; key: string[] }
export interface Match { s: number; e: number; pre: string; he: string; ru: string; en: string; scope: string }
export interface Plan { norm: string; whole: string | null; matches: Match[] }

export function normalize(t: string): string {
  let o = "";
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if ((c >= 0x591 && c <= 0x5bd) || c === 0x5bf || c === 0x5c1 || c === 0x5c2 || c === 0x5c4 || c === 0x5c5 || c === 0x5c7) continue;
    if (c === 0x5f4 || c === 0x201c || c === 0x201d) o += '"';
    else if (c === 0x5f3 || c === 0x2018 || c === 0x2019) o += "'";
    else if (c === 0x5be || c === 0x2013 || c === 0x2014) o += "-";
    else if (c >= 65 && c <= 90) o += String.fromCharCode(c + 32);
    else o += t[i];
  }
  return o;
}

// prefix letter sequences cut off before a term (spec/MATCHING.md, section 4), shortest first
export const PREFIXES = ["ו", "ה", "ב", "כ", "ל", "מ", "ש",
  "וה", "וב", "ול", "ומ", "וכ", "וש", "שה", "שב", "של", "שמ", "שכ", "כש", "בה", "לה", "מה", "כה",
  "ושה", "וכש", "ובה", "ולה", "ומה", "וכה", "ושב", "ושל", "ושמ"];

const isLetter = (c: number) => (c >= 0x5d0 && c <= 0x5ea) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57);
const isInner = (c: number) => c === 34 || c === 39 || c === 45;
const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 11 || c === 12 || c === 0xa0;

export interface Tok { s: number; e: number; t: string }

export function tokenize(n: string): Tok[] {
  const r: Tok[] = [];
  let i = 0;
  while (i < n.length) {
    if (!isLetter(n.charCodeAt(i))) { i++; continue; }
    let j = i + 1;
    while (j < n.length) {
      const c = n.charCodeAt(j);
      if (isLetter(c)) j++;
      else if (isInner(c) && j + 1 < n.length && isLetter(n.charCodeAt(j + 1))) j += 2;
      else break;
    }
    r.push({ s: i, e: j, t: n.substring(i, j) });
    i = j;
  }
  return r;
}

// true when only white space lies between two tokens (or before the first / after the last when given -1 / length)
function spaceOnly(n: string, from: number, to: number): boolean {
  for (let k = from; k < to; k++) if (!isSpace(n.charCodeAt(k))) return false;
  return true;
}

export class Index {
  terms: Term[] = [];
  wholeMap = new Map<string, Term[]>();
  inlineMap = new Map<string, Term[]>(); // by first token, longest first
  unindexable = 0;

  constructor(tsv: string) {
    const lines = tsv.split("\n");
    const head = lines[0].split("\t");
    const col = (name: string) => head.indexOf(name);
    const ih = col("he"), ir = col("ru"), ie = col("en"), is = col("scope"), ig = col("register"), ip = col("prefix"), ifo = col("forms");
    for (let li = 1; li < lines.length; li++) {
      if (lines[li].trim() === "") continue;
      const f = lines[li].split("\t");
      const he = normalize(f[ih]);
      const toks = tokenize(he);
      let ok = toks.length > 0 && toks[0].s === 0 && toks[toks.length - 1].e === he.length;
      for (let k = 1; ok && k < toks.length; k++) if (!spaceOnly(he, toks[k - 1].e, toks[k].s)) ok = false;
      if (!ok) { this.unindexable++; continue; }
      const t: Term = { he: f[ih], ru: f[ir], en: f[ie] ?? "", scope: f[is], register: f[ig], prefix: ip < 0 || f[ip] !== "no", forms: ifo >= 0 && f[ifo] ? f[ifo].split("|") : [], key: toks.map(x => x.t) };
      this.terms.push(t);
      if (t.scope === "whole" || t.scope === "whole+hint") this.add(this.wholeMap, t.key.join(" "), t);
      if (t.scope !== "whole") this.add(this.inlineMap, t.key[0], t);
    }
    for (const l of this.inlineMap.values()) l.sort((a, b) => b.key.length - a.key.length);
  }

  private add(m: Map<string, Term[]>, k: string, t: Term) {
    const l = m.get(k);
    if (l) l.push(t); else m.set(k, [t]);
  }

  private pick(c: Term[], register: string): Term {
    for (const want of [register, "any"]) for (const t of c) if (t.register === want) return t;
    return c[0];
  }

  // the longest terms whose first token is `first` and whose other tokens follow toks[i] with white space only
  private find(n: string, toks: Tok[], i: number, first: string, prefixed: boolean): { terms: Term[]; len: number } | null {
    const cands = this.inlineMap.get(first);
    if (!cands) return null;
    let hit: Term[] | null = null;
    let len = 0;
    for (const t of cands) {
      const L = t.key.length;
      if (hit !== null && L < len) break;
      if (prefixed && !t.prefix) continue;
      if (i + L > toks.length) continue;
      let ok = true;
      for (let k = 1; ok && k < L; k++) {
        if (toks[i + k].t !== t.key[k] || !spaceOnly(n, toks[i + k - 1].e, toks[i + k].s)) ok = false;
      }
      if (ok) { if (hit === null) { hit = []; len = L; } hit.push(t); }
    }
    return hit === null ? null : { terms: hit, len };
  }

  termFor(he: string, register: string): Term | null {
    const toks = tokenize(normalize(he));
    const c = this.inlineMap.get(toks[0]?.t ?? "");
    if (!c) return null;
    const key = toks.map(x => x.t).join(" ");
    const same = c.filter(t => t.key.join(" ") === key);
    return same.length ? this.pick(same, register) : null;
  }

  plan(text: string, register: string): Plan {
    const n = normalize(text);
    const toks = tokenize(n);
    let whole: string | null = null;
    if (toks.length > 0) {
      let ok = true;
      for (let k = 1; ok && k < toks.length; k++) if (!spaceOnly(n, toks[k - 1].e, toks[k].s)) ok = false;
      if (ok) {
        const c = this.wholeMap.get(toks.map(x => x.t).join(" "));
        if (c) whole = this.pick(c, register).ru;
      }
    }
    const matches: Match[] = [];
    let i = 0;
    while (i < toks.length) {
      let hit = this.find(n, toks, i, toks[i].t, false);
      let pre = "";
      if (hit === null) {
        for (const p of PREFIXES) {
          const w = toks[i].t;
          if (w.length >= p.length + 2 && w.startsWith(p)) {
            hit = this.find(n, toks, i, w.substring(p.length), true);
            if (hit !== null) { pre = p; break; }
          }
        }
      }
      if (hit !== null) {
        const t = this.pick(hit.terms, register);
        matches.push({ s: toks[i].s + pre.length, e: toks[i + hit.len - 1].e, pre, he: t.he, ru: t.ru, en: t.en, scope: t.scope });
        i += hit.len;
      } else i++;
    }
    return { norm: n, whole, matches };
  }
}

export function jstr(s: string): string {
  let o = '"';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 34) o += '\\"';
    else if (c === 92) o += "\\\\";
    else if (c < 32) o += "\\u" + c.toString(16).padStart(4, "0");
    else o += s[i];
  }
  return o + '"';
}

export function planJson(p: Plan): string {
  const m = p.matches.map(x => `{"s":${x.s},"e":${x.e},"pre":${jstr(x.pre)},"he":${jstr(x.he)},"ru":${jstr(x.ru)},"en":${jstr(x.en)},"scope":${jstr(x.scope)}}`);
  return `{"norm":${jstr(p.norm)},"whole":${p.whole === null ? "null" : jstr(p.whole)},"matches":[${m.join(",")}]}`;
}

// ---- Case of a Russian term after a preposition (spec/MATCHING.md, section 6) ----

const CASE_OF: { [w: string]: number } = {}; // 0 gent, 1 datv, 2 accs, 3 ablt, 4 loct
for (const w of "без для до из из-за из-под кроме около от после против ради вместо возле вокруг у среди мимо внутри вне помимо насчёт относительно путём посредством вследствие ввиду".split(" ")) CASE_OF[w] = 0;
for (const w of "к ко по согласно благодаря вопреки навстречу".split(" ")) CASE_OF[w] = 1;
for (const w of "через про сквозь за".split(" ")) CASE_OF[w] = 2;
for (const w of "с со над надо перед передо между под".split(" ")) CASE_OF[w] = 3;
for (const w of "о об обо при".split(" ")) CASE_OF[w] = 4;
const DATIVE_VERB = "звоню звонил звонила звонит звонят позвонил позвонила позвоню позвонит позвонить звонить помогаю помогает помогла помог помочь отвечает ответил ответила ответить".split(" ");
const MOTION = "пошёл пошел пошла пошли иду идём идем идти идут ходил ходила ходили еду едем едут ехать поеду поедем поехал поехала поехали приехал приехала приехали приеду приедем приехать ездил ездила езжу отправил отправила отправили отправлю отправляю отправлен отправлена отправить направил направила направлен направлена направляюсь обратился обратилась обратился обращусь обратиться подал подала подали подам подать подаю записал записала записали записан записана записаться запишусь вернулся вернулась вернусь вернуться возвращаюсь прийти придти пришёл пришел пришла пришли приду зашёл зашел зашла зайду заеду звоню звонил звонила позвонил позвонила позвоню позвонить звонить поступил поступила поступить попасть попал попала лечу летел летела полетел вошёл вошел войти вступил вступить перейти перешёл перевёл перевела перевести сдал сдала сдать положить войди войдите зайди зайдите иди идите приезжай приезжайте позвони позвоните отправь отправьте подай подайте повезли повёз повез повезла везу везём привёз привез привезли отвёз отвез отвезли".split(" ");

// the words before a mark without punctuation, as written (case kept), at most `n` from the end
function rawWords(before: string, n: number): string[] {
  const out: string[] = [];
  for (const w of before.split(/[ \t\n\r\u00a0]+/)) {
    let x = "";
    for (let i = 0; i < w.length; i++) { const c = w[i]; if (!"«»\"'“”„()[]{}.,;:!?…—–".includes(c)) x += c; }
    if (x !== "") out.push(x);
  }
  return out.slice(-n);
}

function lastWords(before: string): string[] {
  return rawWords(before, 4).map(w => w.toLowerCase());
}

// two-word prepositions that take the genitive (version 4)
const COMPOUND_GEN = ["в отношении", "в ходе", "в рамках", "в течение", "в результате", "со стороны", "в адрес", "в пользу",
  "в честь", "в качестве", "в лице", "во время", "в составе", "в преддверии", "в интересах"];
// endings of a title noun in the case its preposition asks for: «с канцлером», «от министра», «к послу»
const TITLE_END: { [c: number]: RegExp } = { 0: /(а|я)$/, 1: /(у|ю)$/, 3: /(ом|ем|ём|ой|ей)$/ };

function isUpper(w: string): boolean { const c = w[0]; return c !== c.toLowerCase() && c === c.toUpperCase(); }

// 0..4 as in CASE_OF, or -1 for the nominative (nothing known)
export function caseBefore(before: string): number {
  const ws = lastWords(before);
  if (ws.length === 0) return -1;
  const last = ws[ws.length - 1];
  if (ws.length >= 2 && COMPOUND_GEN.includes(ws[ws.length - 2] + " " + last)) return 0;
  if (last === "в" || last === "во" || last === "на") {
    for (let i = 0; i < ws.length - 1; i++) if (MOTION.includes(ws[i])) return 2;
    return 4;
  }
  if (DATIVE_VERB.includes(last)) return 1;
  const c = CASE_OF[last];
  if (c !== undefined) return c;
  return titleCase(before);
}

// «с канцлером Германии 9301»: the mark stands beside a title noun, after at most two names in the genitive
// (capitalised words); it takes the case of the title when the title has the ending of its preposition's case
function titleCase(before: string): number {
  const raw = rawWords(before, 5);
  let i = raw.length - 1;
  let skipped = 0;
  while (i > 0 && skipped < 2 && isUpper(raw[i])) { i--; skipped++; }
  if (i < 1) return -1;
  const title = raw[i].toLowerCase();
  const c = CASE_OF[raw[i - 1].toLowerCase()];
  if (c === undefined) return -1;
  const end = TITLE_END[c];
  return end !== undefined && end.test(title) ? c : -1;
}

// the Russian text of a term after the words `before`
export function formAfter(t: Term, before: string): string {
  const c = caseBefore(before);
  return c < 0 || t.forms.length !== 5 ? t.ru : t.forms[c];
}

// «в 9301 году»: the second model reads a mark after «в» as a year and adds «году»; the term is never a year,
// so the word goes (journal of Tirgum 1.0.12: «в Тель-Авиве году», «в Хайфе году»). Returns how many characters to skip.
export function yearAfter(rest: string): number {
  const m = /^ (году|года|г\.)(?![\p{L}\p{N}])/u.exec(rest);
  return m ? m[0].length : 0;
}

// replaces every occurrence of `mark` in the model output by the term in the case its neighbour word asks for
export function fill(out: string, mark: string, t: Term): string {
  let res = "";
  let from = 0;
  for (;;) {
    const at = out.indexOf(mark, from);
    if (at < 0) break;
    res += out.substring(from, at) + formAfter(t, res + out.substring(from, at));
    from = at + mark.length;
    from += yearAfter(out.substring(from));
  }
  return res + out.substring(from);
}
