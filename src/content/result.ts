// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// F12: shows the translation the context menu asked for. The background injects this script on
// each menu click (activeTab), so it must not add its listener twice.

import { selectionAnchor, sharedBubble } from './bubble';
import type { TranslateResult } from '../lib/messages';

type Msg = { type: 'result:pending' } | { type: 'result:show'; result: TranslateResult };

const g = globalThis as unknown as { __tirgumResult?: boolean };
if (!g.__tirgumResult) {
  g.__tirgumResult = true;
  const bubble = sharedBubble();
  chrome.runtime.onMessage.addListener((msg: Msg, _sender, sendResponse) => {
    if (msg.type === 'result:pending') {
      bubble.showWindow(selectionAnchor(getSelection()), 'Перевод');
    } else if (msg.type === 'result:show') {
      bubble.showResult(msg.result);
    } else {
      return false;
    }
    sendResponse(true);
    return false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && bubble.open) bubble.hide();
  }, true);
}
