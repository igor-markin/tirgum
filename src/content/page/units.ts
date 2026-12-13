// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Page translation, part 1 (A3, A4, F7, F9): finds what to translate on a page and turns it into
// HTML for the engine. A unit is a run of sibling nodes that reads as one piece of text: all the
// children of a paragraph, a heading, a list item or a table cell, or the inline nodes between two
// blocks in a container that mixes both. Inline markup goes to the engine as tags with an id, so
// links and bold stay in place after translation (see apply.ts).

/** Elements that read inline: they stay inside a unit as tags. */
export const INLINE = new Set([
  'A', 'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I', 'INS', 'LABEL',
  'MARK', 'Q', 'RP', 'RT', 'RUBY', 'S', 'SMALL', 'SPAN', 'STRIKE', 'STRONG', 'SUB', 'SUP', 'TIME',
  'TT', 'U', 'BIG', 'NOBR', 'ACRONYM',
]);
/** Inline elements with no text of their own: they go to the engine as an empty placeholder. */
export const INLINE_OPAQUE = new Set([
  'BR', 'WBR', 'IMG', 'PICTURE', 'SVG', 'MATH', 'CODE', 'KBD', 'SAMP', 'VAR', 'INPUT', 'SELECT',
  'TEXTAREA', 'BUTTON', 'OUTPUT', 'METER', 'PROGRESS', 'CANVAS', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'IFRAME',
]);
/** Never translated, with everything inside (F7). */
const SKIP = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'CODE', 'PRE', 'KBD', 'SAMP', 'VAR', 'TEXTAREA', 'INPUT',
  'SELECT', 'OPTION', 'SVG', 'MATH', 'CANVAS', 'IFRAME', 'OBJECT', 'EMBED', 'VIDEO', 'AUDIO', 'HEAD',
  'TITLE', 'META', 'LINK',
]);
/** Our own elements: the bilingual copy, the tooltip, the selection bubble. */
export const OWN = /^TIRGUM-/;

/** Attributes translated as plain text (F9). */
export const TEXT_ATTRS = ['title', 'alt', 'placeholder', 'aria-label'] as const;

const LETTER = /\p{L}/u;

/** F7: code, fields people type in, translate="no", class="notranslate", and our own elements. */
export function excluded(el: Element): boolean {
  if (SKIP.has(el.tagName.toUpperCase()) || OWN.test(el.tagName)) return true;
  if (el.getAttribute('translate') === 'no' || el.classList.contains('notranslate')) return true;
  const ce = el.getAttribute('contenteditable');
  if (ce !== null && ce !== 'false') return true;
  return false;
}

/**
 * The shadow root of a web component, open or closed: there the page draws its own text, out of
 * reach of querySelector and of a MutationObserver on the body (morning / greeninvoice
 * tax-authority, a Vue micro app in a shadow root, 13.12). chrome.dom reaches closed roots too.
 */
export function shadowOf(el: Element): ShadowRoot | null {
  const dom = (globalThis as { chrome?: { dom?: { openOrClosedShadowRoot?: (e: HTMLElement) => ShadowRoot | null } } }).chrome?.dom;
  try {
    const r = dom?.openOrClosedShadowRoot && el instanceof HTMLElement ? dom.openOrClosedShadowRoot(el) : el.shadowRoot;
    return r ?? el.shadowRoot ?? null;
  } catch {
    return el.shadowRoot ?? null;
  }
}

/** Every element under root (root included), shadow trees of web components included. */
export function allElements(root: Element): Element[] {
  const out: Element[] = [];
  const visit = (el: Element) => {
    out.push(el);
    const sr = OWN.test(el.tagName) ? null : shadowOf(el);
    if (sr) for (const c of Array.from(sr.children)) visit(c);
    for (const c of Array.from(el.children)) visit(c);
  };
  visit(root);
  return out;
}

/** The shadow roots under root (root's own included), nested ones too. */
export function shadowRoots(root: Element): ShadowRoot[] {
  const out: ShadowRoot[] = [];
  for (const el of allElements(root)) {
    const sr = OWN.test(el.tagName) ? null : shadowOf(el);
    if (sr) out.push(sr);
  }
  return out;
}

/** The parent element, or the host when el is at the top of a shadow tree. */
export function parentOrHost(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

/** The page's CSS makes the element a box of its own: display block, flex, grid, or an item of a flex or grid row. */
function laidOutAsBlock(el: Element): boolean {
  if (typeof getComputedStyle !== 'function' || !el.isConnected) return false;
  const d = getComputedStyle(el).display;
  return !!d && d !== 'none' && d !== 'contents' && !d.startsWith('inline');
}

function isInline(n: Node): boolean {
  if (n.nodeType === 3) return true;
  if (n.nodeType !== 1) return true; // comments: ignored, harmless
  const el = n as Element;
  const tag = el.tagName.toUpperCase();
  if (OWN.test(tag)) return true;
  if (INLINE_OPAQUE.has(tag)) return true;
  if (!INLINE.has(tag)) return false;
  // a link or label the page lays out as a block (a menu item in a flex row, a label above its
  // field) is a piece of text of its own, not part of a sentence with its neighbours
  if (laidOutAsBlock(el)) return false;
  // an inline tag that wraps a block (a card link around a heading) is not inline for us
  for (const c of Array.from(el.childNodes)) if (!isInline(c)) return false;
  return true;
}

function hasLetters(nodes: Node[]): boolean {
  for (const n of nodes) {
    if (n.nodeType === 3) { if (LETTER.test(n.nodeValue ?? '')) return true; continue; }
    if (n.nodeType !== 1) continue;
    const el = n as Element;
    if (excluded(el) || INLINE_OPAQUE.has(el.tagName.toUpperCase())) continue;
    if (hasLetters(Array.from(el.childNodes))) return true;
  }
  return false;
}

export interface Unit {
  /** the element whose children (all or a run of them) are translated */
  parent: Element;
  /** the run of children, in order; for a block it is all of them */
  nodes: Node[];
  /** true when nodes are all the children of parent */
  whole: boolean;
}

/**
 * Walk a subtree and return its units in document order. A block whose content is all inline is
 * one unit; a block that mixes blocks and inline text gives one unit for each run of inline nodes
 * between its blocks, and its blocks are walked in turn.
 */
export function collectUnits(root: Element): Unit[] {
  const out: Unit[] = [];
  const walk = (el: Element) => {
    if (excluded(el)) return;
    // a web component: what it draws is in its shadow root; its own children show through slots
    const sr = shadowOf(el);
    if (sr) for (const c of Array.from(sr.children)) walk(c);
    const kids = Array.from(el.childNodes);
    // a button is opaque inside its unit, but its own label is translated as a unit of its own
    const buttons: Element[] = [];
    for (const k of kids) {
      if (k.nodeType !== 1 || !isInline(k)) continue;
      if ((k as Element).tagName.toUpperCase() === 'BUTTON') buttons.push(k as Element);
      else buttons.push(...Array.from((k as Element).querySelectorAll('button')));
    }
    if (kids.every(isInline)) {
      if (hasLetters(kids)) out.push({ parent: el, nodes: kids, whole: true });
      buttons.forEach(walk);
      return;
    }
    let run: Node[] = [];
    const flush = () => {
      // trim whitespace-only text at both ends of a run: it belongs to the layout
      while (run.length && run[0].nodeType === 3 && !(run[0].nodeValue ?? '').trim()) run.shift();
      while (run.length && run[run.length - 1].nodeType === 3 && !(run[run.length - 1].nodeValue ?? '').trim()) run.pop();
      if (run.length && hasLetters(run)) out.push({ parent: el, nodes: run, whole: false });
      run = [];
    };
    for (const k of kids) {
      if (isInline(k)) run.push(k);
      else { flush(); walk(k as Element); }
    }
    flush();
    buttons.forEach(walk);
  };
  walk(root);
  return out;
}

/** Elements under root (root included) with a translatable attribute (F9). */
export function collectAttrs(root: Element): { el: Element; attr: string }[] {
  const out: { el: Element; attr: string }[] = [];
  const all = allElements(root).filter((el) => TEXT_ATTRS.some((a) => el.hasAttribute(a)));
  for (const el of all) {
    if (OWN.test(el.tagName) || el.closest('[translate="no"],.notranslate')) continue;
    for (const attr of TEXT_ATTRS) {
      const v = el.getAttribute(attr);
      if (v && LETTER.test(v)) out.push({ el, attr });
    }
  }
  return out;
}

/** The text of a CSS content value made of strings only ("a" "b"), or null: counters, attr(), url(). */
export function contentText(value: string): string | null {
  const parts = value.match(/"(?:[^"\\]|\\.)*"/g);
  if (!parts || value.replace(/"(?:[^"\\]|\\.)*"/g, '').trim()) return null;
  return parts.map((p) => p.slice(1, -1).replace(/\\([0-9a-f]{1,6}) ?|\\(.)/gi, (_, hex, ch) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch))).join('');
}

/** Elements under root (root included) whose ::before or ::after shows text from CSS. */
export function collectPseudo(root: Element): { el: Element; attr: '::before' | '::after'; value: string }[] {
  const out: { el: Element; attr: '::before' | '::after'; value: string }[] = [];
  for (const el of allElements(root)) {
    if (excluded(el) || el.closest('[translate="no"],.notranslate,' + SKIP_SELECTOR)) continue;
    for (const attr of ['::before', '::after'] as const) {
      const v = contentText(getComputedStyle(el, attr).content);
      if (v && LETTER.test(v)) out.push({ el, attr, value: v });
    }
  }
  return out;
}
const SKIP_SELECTOR = [...SKIP].map((t) => t.toLowerCase()).join(',');

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The HTML the engine gets for a unit and the elements its ids stand for. Text is escaped;
 * inline elements become bare tags with data-t="<id>" (no other attributes: the engine only needs
 * the structure); opaque and excluded elements become an empty <span data-t="<id>"></span>.
 */
export function toHtml(nodes: Node[]): { html: string; refs: Element[]; text: string } {
  const refs: Element[] = [];
  let text = '';
  const ser = (list: Node[]): string => {
    let s = '';
    for (const n of list) {
      if (n.nodeType === 3) {
        const v = (n.nodeValue ?? '').replace(/\s+/g, ' ');
        s += esc(v);
        text += v;
        continue;
      }
      if (n.nodeType !== 1) continue;
      const el = n as Element;
      const tag = el.tagName.toUpperCase();
      const id = refs.push(el) - 1;
      if (tag === 'BR') { s += `<br data-t="${id}">`; text += '\n'; continue; }
      if (excluded(el) || INLINE_OPAQUE.has(tag) || OWN.test(tag)) {
        s += `<span data-t="${id}"></span>`;
        continue;
      }
      const t = tag.toLowerCase();
      s += `<${t} data-t="${id}">${ser(Array.from(el.childNodes))}</${t}>`;
    }
    return s;
  };
  const html = ser(nodes).trim();
  return { html, refs, text: text.replace(/[ \t]+/g, ' ').trim() };
}
