// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Page translation (F1–F10). The background or the popup injects this script into the open tab
// (activeTab) and sends it commands. It finds the units of the page (units.ts), sends what is on
// screen first and the rest after, follows new content, and shows the translation in place
// (mode "replace", original on hover) or under each block (mode "bilingual").

import { buildNodes, remember, replaceRun, restore, runEnd, type Journal } from './page/apply';
import { collectAttrs, collectPseudo, collectUnits, allElements, excluded, OWN, parentOrHost, shadowOf, shadowRoots, toHtml, type Unit } from './page/units';
import { russianFont } from './page/font';
import { boxesAbove, fit, forgetSizes, overflowOf, russianTextElements } from './page/fit';
import { Tooltip } from './page/tooltip';
import { detectScript, type Source } from '../lib/lang';
import { send, type BatchResult, type PageCommand, type PageStatus } from '../lib/messages';

type Mode = PageStatus['mode'];

interface Item {
  unit: Unit;
  source: Source;
  html: string;
  refs: Element[];
  text: string;
  visible: boolean;
  /** has come near the screen at least once: only then is it translated (F4) */
  seen: boolean;
  state: 'pending' | 'sent' | 'done';
  /** where the translation went: the bilingual copy, to remove it on restore */
  copy?: Element;
}
interface AttrItem { el: Element; attr: string; source: Source; value: string; state: 'pending' | 'sent' | 'done' }

/** Batches: a few units each, so the first screen comes back fast and engines share the work. */
const BATCH_UNITS = 8;
const BATCH_CHARS = 1500;
/** Left-to-right mark (invisible): ends a Russian run in a right-to-left line. */
const LRM = '\u200E';

/** Batches in flight: enough to keep three engines busy. */
const IN_FLIGHT = 4;

class PageTranslator {
  state: PageStatus['state'] = 'idle';
  source: Source | null = null;
  mode: Mode = 'replace';
  detail?: string;
  private session = '';
  private items: Item[] = [];
  private attrs: AttrItem[] = [];
  private byParent = new WeakMap<Element, Item[]>();
  private journal: Journal = new Map();
  private styles = new Map<HTMLElement, { dir: string | null; style: string | null }>();
  private attrJournal: { el: Element; attr: string; value: string }[] = [];
  /** text from CSS (::before, ::after): one rule each, in a style element of ours */
  private pseudoRules = new Map<string, string>();
  private pseudoIds = new WeakMap<Element, number>();
  private pseudoEls = new Set<Element>();
  private pseudoNext = 0;
  /** one style element for each tree: a rule in the document does not reach into a shadow root */
  private pseudoStyles = new Map<Document | ShadowRoot, HTMLStyleElement>();
  /** shadow roots the MutationObserver follows: one on the body does not see into them */
  private observed = new WeakSet<ShadowRoot>();
  /** web components found with no shadow root yet: it may come when their script loads */
  private hosts = new Set<Element>();
  private hostTimer = 0;
  /** P3: translations of this tab, in memory only */
  private cache = new Map<string, string>();
  private inFlight = 0;
  /** the visibility observer has reported at least once: before that nothing is known */
  private sawVisible = false;
  private io: IntersectionObserver | null = null;
  private mo: MutationObserver | null = null;
  private tooltip = new Tooltip();
  private applying = false;
  /** how far each box near a translated unit ran past its edge before any translation (fit.ts) */
  private overBefore = new WeakMap<HTMLElement, number>();
  /** boxes around translated text: fitted again when a web font comes or the window narrows */
  private fitted = new Set<HTMLElement>();
  private refitQueued = false;

  status(): PageStatus {
    // only blocks that have come near the screen count: the rest wait for the scroll (F4)
    const total = this.items.filter((i) => i.seen).length + this.attrs.length;
    const done = this.items.filter((i) => i.state === 'done').length + this.attrs.filter((a) => a.state === 'done').length;
    const sent = this.items.filter((i) => i.state !== 'pending').length + this.attrs.filter((a) => a.state !== 'pending').length;
    return { state: this.state, source: this.source, mode: this.mode, done, sent, total, detail: this.detail };
  }

  /**
   * F2, A7: the language of the page from its text, with Chrome's own detector, which works
   * offline and needs no permission. It tells French from English, which letters cannot. If it
   * answers nothing (very short pages), the script of the letters decides.
   */
  async detect(): Promise<Source | 'ru' | 'other'> {
    const sample = ((document.body?.innerText ?? '') + ' ' + shadowText()).replace(/\s+/g, ' ').slice(0, 20000);
    const byScript = detectScript(sample);
    try {
      const { languages } = await chrome.i18n.detectLanguage(sample);
      const best = languages.filter((l) => l.percentage >= 30).sort((a, b) => b.percentage - a.percentage)[0];
      if (!best) return byScript;
      const code = best.language.split('-')[0];
      if (code === 'he' || code === 'iw') return 'he';
      if (code === 'en') return 'en';
      if (code === 'ru') return 'ru';
      return 'other';
    } catch {
      return byScript;
    }
  }

  async loadMode(): Promise<void> {
    const { siteModes } = await chrome.storage.local.get('siteModes') as { siteModes?: Record<string, string> };
    const m = (siteModes ?? {})[location.hostname];
    if (m === 'replace' || m === 'bilingual') this.mode = m;
  }

  async start(): Promise<void> {
    if (this.state === 'translating' || this.state === 'done') return;
    // after Stop or an error the page is part Russian already: carry on, do not detect again
    if (this.state === 'stopped' || this.state === 'error') return this.resume();
    const lang = await this.detect();
    if (lang === 'ru') { this.state = 'russian'; return; }
    if (lang !== 'he' && lang !== 'en') { this.state = 'unsupported'; return; }
    this.source = lang;
    this.state = 'translating';
    this.detail = undefined;
    this.session = Math.random().toString(36).slice(2);
    this.sawVisible = false;
    this.watch();
    this.add(document.body);
    this.tooltip.enable(this.mode === 'replace', (el) => this.originalOf(el));
    this.pump();
  }

  /** Carry on after Stop or an error, with the units already found. */
  private resume(): void {
    this.state = 'translating';
    this.detail = undefined;
    this.session = Math.random().toString(36).slice(2);
    this.watch();
    this.pump();
  }

  /** Follow what comes into view and what the page changes (F4). */
  private watch(): void {
    document.fonts?.addEventListener('loadingdone', this.refitSoon);
    addEventListener('resize', this.refitSoon);
    this.io = new IntersectionObserver((entries) => this.onVisible(entries), { rootMargin: '50% 0px' });
    this.mo = new MutationObserver((records) => this.onMutations(records));
    this.mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    this.observed = new WeakSet();
    if (document.body) this.observeShadows(document.body);
    for (const it of this.items) this.io.observe(it.unit.parent);
    this.hostTimer = setInterval(() => this.checkHosts(), HOST_CHECK_MS) as unknown as number;
  }

  /** Follow changes inside the shadow roots under root, each once. */
  private observeShadows(root: Element): void {
    if (!this.mo) return;
    for (const sr of shadowRoots(root)) {
      if (this.observed.has(sr)) continue;
      this.observed.add(sr);
      this.mo.observe(sr, { childList: true, subtree: true, characterData: true });
    }
    for (const el of allElements(root)) {
      if (el.tagName.includes('-') && !OWN.test(el.tagName) && !shadowOf(el)) this.hosts.add(el);
    }
  }

  /**
   * A web component whose script loads later gets its shadow root without any change the
   * MutationObserver sees in the page: look at those hosts now and then and take in what came.
   */
  private checkHosts(): void {
    if (this.state !== 'translating' && this.state !== 'done') return;
    let added = false;
    for (const el of [...this.hosts]) {
      if (!el.isConnected) { this.hosts.delete(el); continue; }
      if (!shadowOf(el)) continue;
      this.hosts.delete(el);
      const before = this.items.length + this.attrs.length;
      this.add(el);
      added ||= this.items.length + this.attrs.length !== before;
    }
    if (added) {
      if (this.state === 'done') this.state = 'translating';
      this.pump();
    }
  }

  /** Stop (F10): nothing new is sent; what is translated stays. */
  stop(): void {
    if (this.state !== 'translating') return;
    this.state = 'stopped';
    this.disconnect();
    void send({ type: 'page:cancel', session: this.session });
  }

  /** F1: back to the original page. */
  restore(): void {
    if (this.state === 'translating') void send({ type: 'page:cancel', session: this.session });
    this.disconnect();
    this.applying = true;
    this.undoAll();
    this.applying = false;
    this.items = [];
    this.attrs = [];
    this.byParent = new WeakMap();
    this.inFlight = 0;
    this.state = 'idle';
    this.tooltip.enable(false, () => null);
  }

  /** F6: switch how the translation shows; it is remembered for the site. */
  async setMode(mode: Mode): Promise<void> {
    if (mode === this.mode) return;
    this.mode = mode;
    const { siteModes } = await chrome.storage.local.get('siteModes');
    await chrome.storage.local.set({ siteModes: { ...(siteModes ?? {}), [location.hostname]: mode } });
    if (this.state === 'idle' || this.state === 'unsupported' || this.state === 'russian') return;
    // redraw what is done from the cache: no new work for the engines
    this.mo?.takeRecords();
    this.applying = true;
    this.undoAll();
    const done = this.items.filter((it) => it.state === 'done');
    const boxes = this.boxesOf(done);
    for (const it of done) {
      it.refs = toHtml(it.unit.nodes).refs; // the same elements, original children again
      this.show(it, this.cache.get(it.source + it.html) ?? '');
    }
    this.fitBoxes(boxes);
    for (const a of this.attrs) if (a.state === 'done') this.setAttr(a, this.cache.get(a.source + a.value) ?? a.value);
    this.mo?.takeRecords();
    this.applying = false;
    this.tooltip.enable(this.mode === 'replace', (el) => this.originalOf(el));
  }

  private disconnect(): void {
    this.io?.disconnect();
    this.mo?.disconnect();
    this.io = this.mo = null;
    clearInterval(this.hostTimer);
  }

  private undoAll(): void {
    for (const it of this.items) { it.copy?.remove(); it.copy = undefined; }
    restore(this.journal);
    for (const [el, s] of this.styles) {
      if (s.dir === null) el.removeAttribute('dir'); else el.setAttribute('dir', s.dir);
      // the whole attribute, so a page style comes back exactly as it was written
      if (s.style === null) el.removeAttribute('style'); else el.setAttribute('style', s.style);
    }
    forgetSizes(this.styles.keys());
    this.styles.clear();
    this.fitted.clear();
    for (const a of this.attrJournal.reverse()) a.el.setAttribute(a.attr, a.value);
    this.attrJournal = [];
    for (const el of this.pseudoEls) el.removeAttribute('data-tirgum-p');
    this.pseudoEls.clear();
    this.pseudoRules.clear();
    for (const st of this.pseudoStyles.values()) st.remove();
    this.pseudoStyles.clear();
  }

  /** Units and attributes under an element, new ones only. */
  private add(root: Element): void {
    this.observeShadows(root);
    for (const unit of collectUnits(root)) {
      if (this.byParent.get(unit.parent)?.some((i) => i.unit.nodes[0] === unit.nodes[0])) continue;
      const { html, refs, text } = toHtml(unit.nodes);
      const lang = detectScript(text);
      if (lang !== 'he' && lang !== 'en') continue; // Russian or another language: leave it
      const item: Item = { unit, source: lang, html, refs, text, visible: false, seen: false, state: 'pending' };
      this.items.push(item);
      const list = this.byParent.get(unit.parent) ?? [];
      list.push(item);
      this.byParent.set(unit.parent, list);
      this.io?.observe(unit.parent);
    }
    for (const { el, attr } of collectAttrs(root)) {
      if (this.attrs.some((a) => a.el === el && a.attr === attr)) continue;
      const value = el.getAttribute(attr)!;
      const lang = detectScript(value);
      if (lang !== 'he' && lang !== 'en') continue;
      this.attrs.push({ el, attr, source: lang, value, state: 'pending' });
    }
    for (const { el, attr, value } of collectPseudo(root)) {
      if (this.attrs.some((a) => a.el === el && a.attr === attr)) continue;
      const lang = detectScript(value);
      if (lang !== 'he' && lang !== 'en') continue;
      this.attrs.push({ el, attr, source: lang, value, state: 'pending' });
    }
  }

  private onVisible(entries: IntersectionObserverEntry[]): void {
    this.sawVisible = true;
    let any = false;
    for (const e of entries) {
      for (const it of this.byParent.get(e.target) ?? []) {
        if (it.visible !== e.isIntersecting) { it.visible = e.isIntersecting; any = true; }
        if (e.isIntersecting && !it.seen) { it.seen = true; any = true; }
      }
    }
    if (any) {
      if (this.state === 'done') this.state = 'translating'; // scrolled to blocks not yet translated
      this.pump();
    }
  }

  /** F4: new and changed blocks (feeds, lazy loading) are translated as they come. */
  private onMutations(records: MutationRecord[]): void {
    if (this.applying || this.state !== 'translating' && this.state !== 'done') return;
    const roots = new Set<Element>();
    for (const r of records) {
      // a change right under a shadow root: its new elements are roots of their own
      if (r.target instanceof ShadowRoot) {
        for (const n of Array.from(r.addedNodes)) if (n.nodeType === 1 && !OWN.test((n as Element).tagName)) roots.add(n as Element);
        continue;
      }
      const target = r.target.nodeType === 1 ? (r.target as Element) : r.target.parentElement;
      if (!target || target.closest('tirgum-tr, tirgum-tip, tirgum-translate')) continue;
      if (r.type === 'childList') {
        for (const n of Array.from(r.addedNodes)) {
          if (n.nodeType === 1 && !OWN.test((n as Element).tagName)) roots.add(n as Element);
          else if (n.nodeType === 3) roots.add(target);
        }
      } else {
        roots.add(target);
      }
    }
    let added = false;
    for (const el of roots) {
      if (!el.isConnected || el.closest('[translate="no"],.notranslate') || insideExcluded(el)) continue;
      // a text change inside a translated unit: translate that unit again
      const block = blockOf(el);
      const before = this.items.length;
      this.forget(block);
      this.add(block);
      added ||= this.items.length !== before || true;
    }
    if (added) {
      if (this.state === 'done') this.state = 'translating';
      this.pump();
    }
  }

  /** Drop items whose nodes the page replaced, so they can be found again. */
  private forget(block: Element): void {
    const stale = this.byParent.get(block)?.filter((i) => i.unit.nodes.some((n) => !n.isConnected || n.parentNode !== block));
    if (!stale?.length) return;
    this.items = this.items.filter((i) => !stale.includes(i));
    this.byParent.set(block, (this.byParent.get(block) ?? []).filter((i) => !stale.includes(i)));
  }

  private pump(): void {
    if (this.state !== 'translating') return;
    while (this.inFlight < IN_FLIGHT) {
      // F4: what is on or near the screen; the rest waits until the page is scrolled to it
      const visible = this.items.filter((i) => i.state === 'pending' && i.visible);
      const pick = visible.length ? visible : this.items.filter((i) => i.state === 'pending' && i.seen);
      if (!pick.length) break;
      const source = pick[0].source;
      const batch: Item[] = [];
      const hits: [Item, string][] = [];
      let chars = 0;
      for (const it of pick) {
        if (it.source !== source) continue;
        const hit = this.cache.get(it.source + it.html);
        if (hit !== undefined) { it.state = 'done'; hits.push([it, hit]); continue; }
        if (batch.length >= BATCH_UNITS || (batch.length && chars + it.html.length > BATCH_CHARS)) break;
        batch.push(it);
        chars += it.html.length;
      }
      this.applyAll(hits);
      if (!batch.length) continue;
      for (const it of batch) it.state = 'sent';
      this.inFlight++;
      void this.sendBatch(batch, visible.length > 0);
    }
    if (this.inFlight < IN_FLIGHT) this.pumpAttrs();
    const waiting = this.items.some((i) => i.seen && i.state !== 'done') || this.attrs.some((a) => a.state !== 'done');
    if (this.inFlight === 0 && !waiting && this.sawVisible) this.state = 'done';
  }

  private pumpAttrs(): void {
    const pending = this.attrs.filter((a) => a.state === 'pending');
    if (!pending.length) return;
    const source = pending[0].source;
    const batch = pending.filter((a) => a.source === source).slice(0, 32);
    for (const a of batch) a.state = 'sent';
    this.inFlight++;
    const session = this.session;
    send<BatchResult>({ type: 'page:batch', session, source, texts: batch.map((a) => a.value), html: false, visible: false })
      .catch((e): BatchResult => ({ ok: false, error: 'engine', detail: String(e) }))
      .then((r) => {
        if (session !== this.session) return;
        this.inFlight--;
        if (!r.ok) return this.fail(r);
        this.applying = true;
        batch.forEach((a, i) => { this.cache.set(a.source + a.value, r.texts[i]); this.setAttr(a, r.texts[i]); a.state = 'done'; });
        this.mo?.takeRecords();
        this.applying = false;
        this.pump();
      });
  }

  private async sendBatch(batch: Item[], visible: boolean): Promise<void> {
    const session = this.session;
    const r = await send<BatchResult>({ type: 'page:batch', session, source: batch[0].source, texts: batch.map((i) => i.html), html: true, visible })
      .catch((e): BatchResult => ({ ok: false, error: 'engine', detail: String(e) }));
    if (session !== this.session || this.state === 'idle') return;
    this.inFlight--;
    if (!r.ok) {
      for (const it of batch) if (it.state === 'sent') it.state = 'pending';
      if (r.error !== 'cancelled') this.fail(r);
      return;
    }
    batch.forEach((it, i) => {
      this.cache.set(it.source + it.html, r.texts[i]);
      it.state = 'done';
    });
    this.applyAll(batch.map((it, i) => [it, r.texts[i]]));
    this.pump();
  }

  private fail(r: Extract<BatchResult, { ok: false }>): void {
    if (this.state !== 'translating') return;
    this.state = r.error === 'no-models' ? 'no-models' : 'error';
    this.detail = r.detail;
    this.disconnect();
    void send({ type: 'page:cancel', session: this.session });
  }

  /** Show translated units, unless the page has changed them meanwhile; then make rows fit. */
  private applyAll(pairs: [Item, string][]): void {
    const live = pairs.filter(([it]) => !(this.state === 'stopped' && !it.unit.nodes.length)
      && !it.unit.nodes.some((n) => n.parentNode !== it.unit.parent)); // the page replaced it
    if (!live.length) return;
    this.applying = true;
    const boxes = this.boxesOf(live.map(([it]) => it));
    for (const [it, html] of live) this.show(it, html);
    this.fitBoxes(boxes);
    this.mo?.takeRecords();
    this.applying = false;
  }

  /**
   * The boxes around these units, each measured the first time it is seen: before the
   * translation, so a box the page itself lets run over (a carousel, a wide table) is left alone.
   * Read only, so the page is laid out once.
   */
  private boxesOf(items: Item[]): HTMLElement[] {
    const boxes = new Set<HTMLElement>();
    for (const it of items) for (const b of boxesAbove(it.unit.parent)) boxes.add(b);
    for (const b of boxes) if (!this.overBefore.has(b)) this.overBefore.set(b, overflowOf(b));
    return [...boxes];
  }

  /** Boxes that had room before and have none now, innermost first: the Russian text in them fits. */
  private fitBoxes(boxes: HTMLElement[]): void {
    const depth = (e: Element) => { let d = 0; for (let p = e.parentElement; p; p = p.parentElement) d++; return d; };
    for (const box of boxes.sort((a, b) => depth(b) - depth(a))) {
      if ((this.overBefore.get(box) ?? 0) > 1) continue;
      this.fitted.add(box);
      if (overflowOf(box) <= 1) continue;
      const targets = russianTextElements(box, OWN);
      for (const t of targets) this.keepStyle(t);
      fit(box, targets);
    }
  }

  /**
   * Fit again later: a site's web font for Cyrillic often loads only once Russian is on the page
   * (unicode-range), and then the text gets wider than it was when it was measured (taasuka.gov.il,
   * Rubik, 07.12). Also when the window gets narrower.
   */
  private refitSoon = (): void => {
    if (this.refitQueued || this.mode !== 'replace' && this.mode !== 'bilingual') return;
    this.refitQueued = true;
    requestAnimationFrame(() => {
      this.refitQueued = false;
      if (this.state === 'idle' || !this.fitted.size) return;
      const boxes = [...this.fitted].filter((b) => b.isConnected);
      this.applying = true;
      this.fitBoxes(boxes);
      this.mo?.takeRecords();
      this.applying = false;
    });
  };

  private show(it: Item, html: string): void {
    const { parent, nodes, whole } = it.unit;
    if (this.mode === 'replace') {
      const after = runEnd(nodes);
      remember(this.journal, parent);
      const out = buildNodes(html, it.refs, true, this.journal);
      // Russian in a right-to-left line: a colon or full stop at its end sat on the left
      // («:Дата рождения», «.Привет», ps.btl.gov.il 08.12). A left-to-right mark after it keeps it on the right.
      if (/[^\p{L}\p{N}\s]\s*$/u.test(out.map((n) => n.textContent).join('')) && getComputedStyle(parent).direction === 'rtl') {
        const last = out[out.length - 1];
        if (last?.nodeType === Node.TEXT_NODE) last.nodeValue += LRM; else out.push(document.createTextNode(LRM));
      }
      replaceRun(parent, nodes, out, after);
      // the unit's nodes are now the translation: a second translation would start from them
      it.unit = { parent, nodes: whole ? Array.from(parent.childNodes) : out, whole };
      if (whole && parent instanceof HTMLElement) this.ltr(parent);
      if (parent instanceof HTMLElement) this.sans(parent, false);
      for (const n of out) this.sans(n, true);
    } else {
      const copy = document.createElement('tirgum-tr');
      copy.setAttribute('dir', 'ltr');
      copy.setAttribute('lang', 'ru');
      copy.setAttribute('translate', 'no');
      const rtl = getComputedStyle(parent).direction === 'rtl';
      copy.style.cssText = `display:block;margin:.25em 0 0;color:${accentFor(parent)};text-align:${rtl ? 'right' : 'left'};unicode-bidi:isolate`;
      copy.append(...buildNodes(html, it.refs, false, this.journal), badge());
      if (whole) parent.append(copy);
      else parent.insertBefore(copy, runEnd(nodes));
      it.copy = copy;
      this.sans(copy, true);
    }
  }

  /** Never serif under Russian text: an element that holds text, and with deep its elements too. */
  private sans(root: Node, deep: boolean): void {
    if (!(root instanceof HTMLElement)) return;
    for (const el of deep ? [root, ...root.querySelectorAll<HTMLElement>('*')] : [root]) {
      if (!Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue!.trim())) continue;
      const font = russianFont(getComputedStyle(el).fontFamily);
      if (!font) continue;
      if (!OWN.test(el.tagName)) this.keepStyle(el);
      addStyle(el, `font-family: ${font} !important`);
    }
  }

  /** Save an element's dir and style once, to put them back on restore. */
  private keepStyle(el: HTMLElement): void {
    if (!this.styles.has(el)) this.styles.set(el, { dir: el.getAttribute('dir'), style: el.getAttribute('style') });
  }

  /**
   * F8: Russian reads left to right, the page keeps its layout. Not dir="ltr": that flips the
   * element's logical sides (padding-inline-start, start alignment), and text ran under radio
   * circles on taasuka.gov.il (07.12). unicode-bidi: plaintext takes each paragraph's direction
   * from its own text; the element stays rtl, and its alignment is kept as it was drawn.
   */
  private ltr(el: HTMLElement): void {
    const cs = getComputedStyle(el);
    if (cs.direction !== 'rtl') return;
    this.keepStyle(el);
    const align = cs.textAlign === 'start' ? 'right' : cs.textAlign === 'end' ? 'left' : cs.textAlign;
    addStyle(el, `unicode-bidi: plaintext; text-align: ${align}`);
  }

  private setAttr(a: AttrItem, value: string): void {
    if (a.attr.startsWith('::')) return this.setPseudo(a, value);
    if (this.mode === 'bilingual' && a.attr !== 'title') return; // placeholders and alt stay as they are
    this.attrJournal.push({ el: a.el, attr: a.attr, value: a.el.getAttribute(a.attr) ?? a.value });
    a.el.setAttribute(a.attr, this.mode === 'bilingual' ? `${a.value}\n${value}` : value);
  }

  /** Text the page puts in with CSS: our rule wins over the page's, the original comes back on restore. */
  private setPseudo(a: AttrItem, value: string): void {
    if (this.mode === 'bilingual') return; // like alt and placeholder: the original stays
    let id = this.pseudoIds.get(a.el);
    if (id === undefined) this.pseudoIds.set(a.el, (id = this.pseudoNext++));
    const font = russianFont(getComputedStyle(a.el, a.attr).fontFamily);
    const css = (t: string) => '"' + t.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\A ') + '"';
    this.pseudoRules.set(`${id}${a.attr}`,
      `[data-tirgum-p="${id}"]${a.attr}{content:${css(value)} !important;${font ? `font-family:${font} !important;` : ''}}`);
    a.el.setAttribute('data-tirgum-p', String(id));
    this.pseudoEls.add(a.el);
    // the rule goes into the element's own tree: a rule in the document does not reach a shadow root
    const tree = a.el.getRootNode() instanceof ShadowRoot ? (a.el.getRootNode() as ShadowRoot) : document;
    let style = this.pseudoStyles.get(tree);
    if (!style?.isConnected) {
      style = document.createElement('style');
      style.setAttribute('data-tirgum', '');
      if (tree instanceof ShadowRoot) tree.append(style); else (document.head ?? document.documentElement).append(style);
      this.pseudoStyles.set(tree, style);
    }
    const mine = [...this.pseudoEls].filter((e) => (e.getRootNode() instanceof ShadowRoot ? e.getRootNode() : document) === tree)
      .map((e) => String(this.pseudoIds.get(e)));
    style.textContent = [...this.pseudoRules].filter(([k]) => mine.some((id) => k.startsWith(id + '::'))).map(([, v]) => v).join('\n');
  }

  /** F5: the original text of the translated unit under the pointer. */
  private originalOf(el: Element): { text: string; source: Source } | null {
    for (let e: Element | null = el; e && e !== document.body; e = parentOrHost(e)) {
      const items = this.byParent.get(e)?.filter((i) => i.state === 'done');
      if (items?.length) return { text: items.map((i) => i.text).join(' '), source: items[0].source };
    }
    return null;
  }
}

/**
 * Add a declaration to an element's style attribute. Through the attribute, not el.style: Chrome
 * writes a changed el.style back to the attribute lazily, and after a restore that removed the
 * attribute it could come back as style="".
 */
function addStyle(el: HTMLElement, decl: string): void {
  const old = (el.getAttribute('style') ?? '').trim();
  el.setAttribute('style', old ? `${old.replace(/;?$/, ';')} ${decl}` : decl);
}

/** How often hosts of web components are looked at for a shadow root that came later. */
const HOST_CHECK_MS = 1500;

/** Text drawn in shadow roots (web components): document.body.innerText leaves it out. */
function shadowText(): string {
  if (!document.body) return '';
  let out = '';
  for (const sr of shadowRoots(document.body)) {
    const walker = document.createTreeWalker(sr, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && out.length < 20000; n = walker.nextNode()) {
      const p = n.parentElement;
      if (p && /^(STYLE|SCRIPT|NOSCRIPT|TEMPLATE)$/.test(p.tagName)) continue;
      out += ' ' + n.nodeValue;
    }
    if (out.length >= 20000) break;
  }
  return out;
}

const ACCENT_INK = 'oklch(43% 0.2 262)';
/** On a dark background (light text: a site's header, a button) the dark blue would not be seen. */
const ACCENT_LIGHT = 'oklch(87% 0.08 250)';

/** Lightness of a computed colour, 0–1, or null when it is not rgb() or oklch(). */
function lightness(color: string): number | null {
  const ok = color.match(/^oklch\(\s*([\d.]+)(%?)/);
  if (ok) return parseFloat(ok[1]) / (ok[2] ? 100 : 1);
  const rgb = color.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (!rgb) return null;
  const [r, g, b] = rgb.slice(1, 4).map((v) => parseFloat(v) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The colour of a bilingual copy: dark blue under dark text, light blue under light text. */
function accentFor(el: Element): string {
  const l = lightness(getComputedStyle(el).color);
  return l !== null && l > 0.6 ? ACCENT_LIGHT : ACCENT_INK;
}

/** "RU" next to each bilingual translation: not only the colour tells it apart. */
function badge(): HTMLElement {
  const b = document.createElement('tirgum-badge');
  b.setAttribute('aria-hidden', 'true');
  b.textContent = 'RU';
  b.style.cssText = 'display:inline-block;margin-inline-start:8px;padding:0 3px;font:700 11px/1.4 system-ui,sans-serif;border:1px solid currentColor;border-radius:3px;vertical-align:middle';
  return b;
}

function insideExcluded(el: Element): boolean {
  for (let e: Element | null = el; e; e = parentOrHost(e)) if (excluded(e)) return true;
  return false;
}

/** The nearest element that is not inline: where units are looked for after a change. */
function blockOf(el: Element): Element {
  let e: Element = el;
  while (e.parentElement && e !== document.body && getComputedStyle(e).display.startsWith('inline')) e = e.parentElement;
  return e;
}

const g = globalThis as unknown as { __tirgumPage?: PageTranslator };
if (!g.__tirgumPage) {
  const page = (g.__tirgumPage = new PageTranslator());
  const ready = page.loadMode();
  chrome.runtime.onMessage.addListener((msg: PageCommand, _sender, sendResponse) => {
    if (!msg?.type?.startsWith('page:')) return false;
    void ready.then(async () => {
      switch (msg.type) {
        case 'page:start': await page.start(); break;
        // Igor 08.12: auto translation, only of a Hebrew page that is not translated yet
        case 'page:auto':
          if (page.state === 'idle' && (await page.detect()) === 'he') await page.start();
          break;
        case 'page:toggle':
          if (page.state === 'idle' || page.state === 'unsupported' || page.state === 'russian') await page.start();
          else page.restore();
          break;
        case 'page:restore': page.restore(); break;
        case 'page:stop': page.stop(); break;
        case 'page:mode': await page.setMode(msg.mode); break;
      }
      if (page.state === 'idle' && msg.type === 'page:status') {
        const lang = await page.detect();
        sendResponse({ ...page.status(), source: lang === 'he' || lang === 'en' ? lang : null, state: lang === 'ru' ? 'russian' : lang === 'other' ? 'unsupported' : 'idle' });
        return;
      }
      sendResponse(page.status());
    });
    return true;
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') page['tooltip'].hide(); }, true);
}
