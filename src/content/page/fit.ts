// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Russian is longer than Hebrew and English. In a row that does not wrap (a site's main menu, a
// toolbar) the translation can run out of its box and under its neighbours: on taasuka.gov.il
// the last menu item went under the search field (Igor, 07.12). A box that had room before the
// translation and has none after gets its Russian text smaller, down to MIN_SCALE; if that is not
// enough, the widest items may break onto two lines, one by one, until the row fits.

/** How far a box's content runs past it, in CSS pixels. */
export const overflowOf = (el: Element): number => el.scrollWidth - el.clientWidth;

/** Text is never made smaller than this share of its size, nor than MIN_PX (unless it was). */
export const MIN_SCALE = 0.8;
export const MIN_PX = 12;
/** How many levels above a translated unit a box that ran out of room is looked for. */
export const LEVELS = 6;

const CYRILLIC = /[а-яё]/i;

/** The element and its parents, LEVELS of them, below body. */
export function boxesAbove(el: Element): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let e: Element | null = el; e && out.length <= LEVELS && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    if (e instanceof HTMLElement) out.push(e);
  }
  return out;
}

/** Elements under a box that hold Russian text of their own: what is made smaller or wrapped. */
export function russianTextElements(box: Element, own: RegExp): HTMLElement[] {
  const found = new Set<HTMLElement>();
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const p = n.parentElement;
    if (p instanceof HTMLElement && !own.test(p.tagName) && CYRILLIC.test(n.nodeValue ?? '')) found.add(p);
  }
  return [...found];
}

/** Set or take away one declaration of ours (always !important) in an element's style attribute. */
export function setOwn(el: HTMLElement, prop: string, value: string | null): void {
  const re = new RegExp(`(^|;)\\s*${prop}\\s*:[^;]*!important\\s*(?=;|$)`, 'g');
  let s = (el.getAttribute('style') ?? '').replace(re, '$1').replace(/;\s*;/g, ';').replace(/^\s*;\s*/, '').replace(/;\s*$/, '').trim();
  if (value !== null) s = s ? `${s.replace(/;?$/, ';')} ${prop}: ${value} !important` : `${prop}: ${value} !important`;
  if (s) el.setAttribute('style', s);
  else el.removeAttribute('style');
}

const BASE = new WeakMap<HTMLElement, number>();

/** Forget the sizes of elements whose style the page got back (restore). */
export function forgetSizes(els: Iterable<HTMLElement>): void {
  for (const e of els) BASE.delete(e);
}

export type FitResult = 'fits' | 'smaller' | 'wrapped' | 'over';

/**
 * Make the Russian text in a box fit it. The caller saves the elements' style attributes first,
 * to put them back on restore. Transitions are off while sizes change: a page that animates
 * font-size (taasuka does) would otherwise be measured mid-way.
 */
export function fit(box: HTMLElement, targets: HTMLElement[]): FitResult {
  const over = () => overflowOf(box) > 1;
  if (!over() || !targets.length) return 'fits';
  // the size before any fit of ours: a second fit (a web font came, the window got narrower)
  // starts from it again, so text is never made smaller twice over
  const base = targets.map((t) => {
    let b = BASE.get(t);
    if (b === undefined) BASE.set(t, (b = parseFloat(getComputedStyle(t).fontSize)));
    return b;
  });
  for (const t of targets) setOwn(t, 'transition', 'none');
  let result: FitResult = 'over';
  for (let step = 1; result === 'over' && 1 - step * 0.05 >= MIN_SCALE - 1e-9; step++) {
    const scale = 1 - step * 0.05;
    targets.forEach((t, i) => setOwn(t, 'font-size', `${Math.max(Math.min(base[i], MIN_PX), base[i] * scale).toFixed(2)}px`));
    if (!over()) result = 'smaller';
  }
  if (result === 'over') {
    const widest = [...targets].sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width);
    for (const t of widest) {
      setOwn(t, 'white-space', 'normal');
      setOwn(t, 'text-wrap', 'balance');
      if (!over()) { result = 'wrapped'; break; }
    }
  }
  for (const t of targets) setOwn(t, 'transition', null);
  return result;
}
