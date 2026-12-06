// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The small button next to a selection and the translation window (F11, F12), drawn in a closed
// Shadow DOM so page styles cannot reach them (A4).

import type { TranslateResult } from '../lib/messages';
import { send } from '../lib/messages';
import { KEYS, TOKENS } from '../ui/tokens';

const CSS = `
:host{all:initial}
.root{${TOKENS};--font:system-ui,-apple-system,"Segoe UI",sans-serif;font-family:var(--font);color:var(--ink);position:fixed;inset:0;pointer-events:none;z-index:2147483647}
.btn{position:fixed;width:32px;height:32px;border:2px solid var(--surface);border-radius:16px;background:var(--accent);display:flex;align-items:center;justify-content:center;box-shadow:var(--shadow-tip);cursor:pointer;pointer-events:auto;padding:0}
.win{position:fixed;width:min(420px,calc(100vw - 24px));box-sizing:border-box;background:var(--surface);border:1px solid var(--line);box-shadow:var(--shadow-pop);padding:12px 14px 14px;display:flex;flex-direction:column;gap:10px;pointer-events:auto;font-size:15px;line-height:1.5}
.head{display:flex;justify-content:space-between;align-items:center;font-size:var(--fs-xs);color:var(--muted)}
.x{width:32px;height:32px;border:0;background:transparent;font-size:20px;color:var(--ink-2);cursor:pointer;margin:-6px -8px -6px 0}
.text{font-size:16px;white-space:pre-wrap;max-height:50vh;overflow:auto;direction:ltr;text-align:left}
.muted{color:var(--muted)}
.row{display:flex;gap:8px;align-items:center}
.copy{height:36px;padding:0 14px;font-size:var(--fs-s);font-weight:600;display:flex;align-items:center;gap:6px}
.done{font-size:var(--fs-xs);color:var(--ink-2)}
a{color:var(--accent);cursor:pointer;text-decoration:underline}
${KEYS}`;

const ICON_TRANSLATE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h8M8 3v2M6 5c0 4 2 7 5 8M10 5c0 3-2 7-6 8"/><path d="M13 21l4-9 4 9M14.5 18h5"/></svg>';
const ICON_COPY = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/></svg>';

const ERRORS: Record<string, string> = {
  'no-models': 'Языки ещё не скачаны.',
  unsupported: 'Этот язык пока не поддерживается: переводим с иврита и английского.',
  'too-long': 'Слишком длинный текст: выделите меньше.',
  engine: 'Не удалось перевести.',
};

declare const __TEST__: boolean;

export interface Anchor { left: number; top: number; bottom: number; right: number }

export class Bubble {
  readonly host: HTMLElement;
  private root: HTMLDivElement;
  private btn: HTMLButtonElement | null = null;
  private win: HTMLDivElement | null = null;

  constructor(private onOpenOptions: () => void) {
    this.host = document.createElement('tirgum-translate');
    // test builds open the shadow root so Playwright can read the window
    const shadow = this.host.attachShadow({ mode: __TEST__ ? 'open' : 'closed' });
    const style = document.createElement('style');
    style.textContent = CSS;
    this.root = document.createElement('div');
    this.root.className = 'root';
    shadow.append(style, this.root);
    (document.body ?? document.documentElement).append(this.host);
  }

  contains(node: EventTarget | null): boolean {
    return node === this.host;
  }

  /** The page may have removed our element (single-page apps redraw the body). */
  private attach(): void {
    if (!this.host.isConnected) (document.body ?? document.documentElement).append(this.host);
  }

  showButton(a: Anchor, onClick: () => void): void {
    this.hide();
    this.attach();
    const b = document.createElement('button');
    b.className = 'btn';
    b.type = 'button';
    b.setAttribute('aria-label', 'Перевести выделенное');
    b.title = 'Перевести на русский';
    b.innerHTML = ICON_TRANSLATE;
    const x = Math.min(Math.max(a.right + 4, 4), innerWidth - 40);
    const y = a.bottom + 6 + 32 > innerHeight ? Math.max(a.top - 38, 4) : a.bottom + 6;
    b.style.left = x + 'px';
    b.style.top = y + 'px';
    b.addEventListener('mousedown', (e) => e.preventDefault()); // keep the selection
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    this.root.append(b);
    this.btn = b;
  }

  showWindow(a: Anchor | null, title: string): void {
    this.btn?.remove();
    this.btn = null;
    this.win?.remove();
    this.attach();
    const w = document.createElement('div');
    w.className = 'win cut';
    w.setAttribute('role', 'dialog');
    w.setAttribute('aria-label', 'Перевод выделенного');
    const head = document.createElement('div');
    head.className = 'head';
    const t = document.createElement('span');
    t.textContent = title;
    const x = document.createElement('button');
    x.className = 'x';
    x.type = 'button';
    x.setAttribute('aria-label', 'Закрыть');
    x.textContent = '×';
    x.addEventListener('click', () => this.hide());
    w.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.hide(); });
    head.append(t, x);
    const body = document.createElement('div');
    body.className = 'text muted';
    body.textContent = 'Перевожу…';
    w.append(head, body);
    this.root.append(w);
    this.win = w;
    const width = w.offsetWidth || 420;
    const left = a ? Math.min(Math.max(a.left, 12), innerWidth - width - 12) : innerWidth - width - 12;
    w.style.left = left + 'px';
    w.style.top = (a ? Math.min(a.bottom + 8, innerHeight - 160) : 12) + 'px';
  }

  showResult(r: TranslateResult): void {
    if (!this.win) return;
    const [head, body] = this.win.children as unknown as [HTMLElement, HTMLElement];
    this.win.querySelector('.row')?.remove();
    if (r.ok) {
      (head.firstChild as HTMLElement).textContent = (r.source === 'he' ? 'Иврит' : 'Английский') + ' → русский';
      body.className = 'text';
      body.textContent = r.text;
      const row = document.createElement('div');
      row.className = 'row';
      const copy = document.createElement('button');
      copy.className = 'key key--primary copy';
      copy.type = 'button';
      copy.innerHTML = ICON_COPY + '<span>Скопировать</span>';
      const done = document.createElement('span');
      done.className = 'done';
      done.setAttribute('aria-live', 'polite');
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(r.text);
          done.textContent = 'Скопировано';
        } catch {
          done.textContent = 'Не удалось скопировать';
        }
      });
      row.append(copy, done);
      this.win.append(row);
    } else {
      body.className = 'text';
      body.textContent = ERRORS[r.error] ?? ERRORS.engine;
      if (r.error === 'no-models') {
        const row = document.createElement('div');
        row.className = 'row';
        const link = document.createElement('a');
        link.textContent = 'Открыть настройки языков';
        link.addEventListener('click', () => this.onOpenOptions());
        row.append(link);
        this.win.append(row);
      }
    }
  }

  hideButton(): void {
    this.btn?.remove();
    this.btn = null;
  }

  hide(): void {
    this.btn?.remove();
    this.win?.remove();
    this.btn = null;
    this.win = null;
  }

  get open(): boolean {
    return !!(this.btn || this.win);
  }
}

/** Where the selection ends, in viewport coordinates. */
export function selectionAnchor(sel: Selection | null): Anchor | null {
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const rects = sel.getRangeAt(0).getClientRects();
  const last = rects[rects.length - 1] ?? sel.getRangeAt(0).getBoundingClientRect();
  const first = rects[0] ?? last;
  if (!last || (last.width === 0 && last.height === 0)) return null;
  return { left: first.left, top: first.top, bottom: last.bottom, right: last.right };
}

/** F7: no button for text inside fields people type in. */
export function inEditable(sel: Selection): boolean {
  const n = sel.anchorNode;
  const el = n && (n.nodeType === 1 ? (n as Element) : n.parentElement);
  return !!el?.closest('input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]');
}

/**
 * One bubble per page: the selection script and the context-menu script run in the same
 * isolated world and share it.
 */
export function sharedBubble(): Bubble {
  const g = globalThis as unknown as { __tirgumBubble?: Bubble };
  g.__tirgumBubble ??= new Bubble(() => void send({ type: 'open-options', tab: 'languages' }));
  return g.__tirgumBubble;
}
