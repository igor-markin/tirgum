// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

import { describe, expect, it } from 'vitest';
import { nothingToTranslate, protect } from '../src/lib/keep';

describe('addresses the models must not touch', () => {
  it('sends an e-mail address as a placeholder and puts it back', () => {
    const p = protect('<b data-t="0">כתובת: 1234567@GMAIL.COM</b>');
    expect(p.html).toBe('<b data-t="0">כתובת: <span data-k="0"></span></b>');
    expect(p.restore('<b data-t="0">Адрес: <span data-k="0"></span></b>')).toBe('<b data-t="0">Адрес: 1234567@GMAIL.COM</b>');
  });

  it('keeps the full stop after a link outside it', () => {
    const p = protect('ראו https://www.btl.gov.il/x?a=1&amp;b=2.');
    expect(p.html).toBe('ראו <span data-k="0"></span>.');
    expect(p.restore('См. <span data-k="0"></span>.')).toBe('См. https://www.btl.gov.il/x?a=1&amp;b=2.');
  });

  it('adds an address the engine dropped at the end', () => {
    const p = protect('שלחו ל-a@b.co.il');
    expect(p.restore('Отправьте на')).toBe('Отправьте на a@b.co.il');
  });

  it('leaves text without addresses as it is', () => {
    const p = protect('<a data-t="1">שלום</a>');
    expect(p.html).toBe('<a data-t="1">שלום</a>');
  });

  it('finds texts with nothing to translate', () => {
    expect(nothingToTranslate('<b data-t="0">1234567@GMAIL.COM</b>')).toBe(true);
    expect(nothingToTranslate('053-1234567')).toBe(true);
    expect(nothingToTranslate('22/01/1990 &amp; 3')).toBe(true);
    expect(nothingToTranslate('22/01/1990 (גיל: 36.11)')).toBe(false);
    expect(nothingToTranslate('Maccabi')).toBe(false);
  });
});
