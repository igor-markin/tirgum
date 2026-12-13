// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// F5: in mode "replace" the original text shows in a tooltip when the pointer rests on a
// translated block. Drawn in a closed Shadow DOM so page styles cannot reach it (A4).

declare const __TEST__: boolean;

export type Lookup = (el: Element) => { text: string; source: 'he' | 'en' } | null;

const CSS = `
:host{all:initial}
.tip{position:fixed;max-width:min(420px,calc(100vw - 24px));box-sizing:border-box;background:oklch(21% 0.024 262);color:oklch(98.6% 0.005 250);border-radius:10px;padding:10px 12px;box-shadow:0 6px 20px oklch(21% 0.028 262 / 0.22);font:400 15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;z-index:2147483646;pointer-events:none;display:flex;flex-direction:column;gap:4px}
.head{font-size:12px;font-weight:600;color:oklch(69% 0.022 256)}
.he{font-family:"IBM Plex Sans Hebrew",system-ui,sans-serif;direction:rtl;text-align:right;unicode-bidi:isolate}
.en{direction:ltr;text-align:left}`;

const DELAY = 350;

export class Tooltip {
  private host: HTMLElement | null = null;
  private root: ShadowRoot | null = null;
  private tip: HTMLElement | null = null;
  private timer = 0;
  private on = false;
  private lookup: Lookup = () => null;
  private move = (e: MouseEvent) => this.onMove(e);

  enable(on: boolean, lookup: Lookup): void {
    this.lookup = lookup;
    if (on === this.on) return;
    this.on = on;
    if (on) document.addEventListener('mousemove', this.move, { passive: true });
    else { document.removeEventListener('mousemove', this.move); this.hide(); }
  }

  private onMove(e: MouseEvent): void {
    clearTimeout(this.timer);
    // inside a web component the event reaches the document retargeted to its host: take the real target
    const el = (e.composedPath()[0] ?? e.target) as Element | null;
    if (!el || el.nodeType !== 1) return this.hide();
    if (this.tip && this.inside(e)) return;
    this.hide();
    const x = e.clientX, y = e.clientY;
    this.timer = setTimeout(() => {
      const found = this.lookup(el);
      if (found?.text) this.show(found.text, found.source, x, y);
    }, DELAY) as unknown as number;
  }

  private inside(e: MouseEvent): boolean {
    const r = this.tip!.getBoundingClientRect();
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }

  private show(text: string, source: 'he' | 'en', x: number, y: number): void {
    if (!this.host) {
      this.host = document.createElement('tirgum-tip');
      this.root = this.host.attachShadow({ mode: __TEST__ ? 'open' : 'closed' });
      const style = document.createElement('style');
      style.textContent = CSS;
      this.root.append(style);
      (document.body ?? document.documentElement).append(this.host);
    }
    if (!this.host.isConnected) (document.body ?? document.documentElement).append(this.host);
    const tip = document.createElement('div');
    tip.className = 'tip';
    const head = document.createElement('div');
    head.className = 'head';
    head.textContent = source === 'he' ? 'Оригинал на иврите' : 'Оригинал на английском';
    const body = document.createElement('div');
    body.className = source === 'he' ? 'he' : 'en';
    body.textContent = text.length > 600 ? text.slice(0, 600) + '…' : text;
    tip.append(head, body);
    this.root!.append(tip);
    this.tip = tip;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(Math.max(x + 12, 8), innerWidth - w - 8) + 'px';
    tip.style.top = (y + 18 + h > innerHeight ? Math.max(y - h - 12, 8) : y + 18) + 'px';
  }

  hide(): void {
    clearTimeout(this.timer);
    this.tip?.remove();
    this.tip = null;
  }
}
