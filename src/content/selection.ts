// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// F11: a small button next to selected text; a click shows the translation. Registered on all
// sites only when the user turned the button on and gave access to all sites (F13, P5).

import { inEditable, selectionAnchor, sharedBubble } from './bubble';
import { MAX_SELECTION, send, type TranslateResult } from '../lib/messages';
import { detectScript } from '../lib/lang';

const g = globalThis as unknown as { __tirgumSelection?: boolean };
if (!g.__tirgumSelection) {
  g.__tirgumSelection = true;
  const bubble = sharedBubble();

  /** The button shows only for text we can translate: Hebrew or English letters. */
  function offerable(sel: Selection): string | null {
    const text = sel.toString().trim();
    if (!text || inEditable(sel)) return null;
    const lang = detectScript(text.slice(0, 2000));
    return lang === 'he' || lang === 'en' ? text : null;
  }

  async function translate(text: string, anchor: ReturnType<typeof selectionAnchor>): Promise<void> {
    bubble.showWindow(anchor, 'Перевод');
    const result: TranslateResult = text.length > MAX_SELECTION
      ? { ok: false, error: 'too-long' }
      : await send<TranslateResult>({ type: 'translate', text }).catch((e) => ({ ok: false as const, error: 'engine' as const, detail: String(e) }));
    bubble.showResult(result);
  }

  document.addEventListener('mouseup', (e) => {
    if (bubble.contains(e.target)) return;
    // the selection settles after mouseup
    setTimeout(() => {
      const sel = getSelection();
      if (!sel) return;
      const text = offerable(sel);
      const anchor = selectionAnchor(sel);
      if (!text || !anchor) return;
      bubble.showButton(anchor, () => void translate(text, anchor));
    }, 0);
  }, true);

  document.addEventListener('mousedown', (e) => {
    if (!bubble.contains(e.target) && bubble.open) bubble.hide();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && bubble.open) bubble.hide();
  }, true);
  document.addEventListener('selectionchange', () => {
    // the button belongs to a selection; the window stays until closed
    if (getSelection()?.isCollapsed) bubble.hideButton();
  });
}
