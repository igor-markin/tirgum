// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// T1 for page translation: which parts of a page become units, what the engine gets, and that
// putting the translation back keeps the markup and gives the original back (F5, F7, F9).
//
// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { collectAttrs, collectUnits, contentText, parentOrHost, shadowRoots, toHtml } from '../src/content/page/units';
import { buildNodes, remember, replaceRun, restore, runEnd, type Journal } from '../src/content/page/apply';

function body(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.body;
}
const units = (html: string) => collectUnits(body(html));
const htmlOf = (html: string) => units(html).map((u) => toHtml(u.nodes).html);

/** Translate every unit of the page with a function over its HTML, as the engine would. */
function translatePage(root: HTMLElement, fake: (html: string) => string, reuse = true): Journal {
  const journal: Journal = new Map();
  for (const unit of collectUnits(root)) {
    const { html, refs } = toHtml(unit.nodes);
    const after = runEnd(unit.nodes);
    remember(journal, unit.parent);
    const out = buildNodes(fake(html), refs, reuse, journal);
    replaceRun(unit.parent, unit.nodes, out, after);
  }
  return journal;
}

describe('collectUnits', () => {
  it('makes a link or label laid out as a block a unit of its own', () => {
    expect(htmlOf('<div><label style="display:block">Name</label><input><label style="display:block">Phone</label><input></div>'))
      .toEqual(['Name', 'Phone']);
    expect(htmlOf('<header style="display:flex"><b>Site</b><a href="#" style="display:block">Account</a><a href="#" style="display:block">Pay</a></header>'))
      .toEqual(['<b data-t="0">Site</b>', 'Account', 'Pay']);
  });

  it('makes one unit of a paragraph, heading, list item and table cell', () => {
    expect(htmlOf('<h1>Head</h1><p>Text</p><ul><li>One</li><li>Two</li></ul>'))
      .toEqual(['Head', 'Text', 'One', 'Two']);
    expect(htmlOf('<table><tr><td>A one</td><td>B two</td></tr></table>'))
      .toEqual(['A one', 'B two']);
  });

  it('keeps inline markup inside the unit, with an id per element', () => {
    expect(htmlOf('<p>Read <a href="/x"><b>this</b> page</a> now</p>'))
      .toEqual(['Read <a data-t="0"><b data-t="1">this</b> page</a> now']);
  });

  it('splits a container that mixes text and blocks', () => {
    expect(htmlOf('<div>Lead in<p>Inside</p>Tail out</div>')).toEqual(['Lead in', 'Inside', 'Tail out']);
  });

  it('does not translate code, fields, translate="no" or notranslate (F7)', () => {
    expect(htmlOf('<p>Keep <code>const x</code> here</p>'))
      .toEqual(['Keep <span data-t="0"></span> here']);
    expect(units('<pre>code here</pre><p translate="no">Skip</p><p class="notranslate">Skip</p>')).toHaveLength(0);
    expect(units('<div contenteditable="true"><p>Draft</p></div>')).toHaveLength(0);
    expect(units('<script>var a = "text"</script><style>.a{color:red}</style>')).toHaveLength(0);
  });

  it('skips blocks without letters', () => {
    expect(units('<p>123 — 456</p><p><img src="a.png"></p>')).toHaveLength(0);
  });

  it('treats an inline tag around a block as a block', () => {
    // the heading is its own unit; the text beside it is a run inside the link
    expect(htmlOf('<a href="/x"><h2>Title</h2><span>Note</span></a>'))
      .toEqual(['Title', '<span data-t="0">Note</span>']);
  });

  it('takes a line break as a line break', () => {
    expect(htmlOf('<p>One<br>Two</p>')).toEqual(['One<br data-t="0">Two']);
  });
});

describe('collectAttrs (F9)', () => {
  it('finds title, alt, placeholder and aria-label', () => {
    const found = collectAttrs(body('<img alt="Flower" title="Look"><input placeholder="City"><button aria-label="Close"></button>'))
      .map((a) => a.attr + '=' + a.el.getAttribute(a.attr));
    expect(found.sort()).toEqual(['alt=Flower', 'aria-label=Close', 'placeholder=City', 'title=Look']);
  });

  it('leaves out attributes without letters and notranslate subtrees', () => {
    expect(collectAttrs(body('<img alt="12"><div class="notranslate"><img alt="Flower"></div>'))).toHaveLength(0);
  });
});

describe('putting the translation back', () => {
  const RU: Record<string, string> = {
    'Read <a data-t="0"><b data-t="1">this</b> page</a> now': 'Читай <a data-t="0"><b data-t="1">эту</b> страницу</a> сейчас',
  };

  it('keeps the page\'s own elements, so links and listeners survive', () => {
    const root = body('<p>Read <a href="/x"><b>this</b> page</a> now</p>');
    const link = root.querySelector('a')!;
    let clicks = 0;
    link.addEventListener('click', () => clicks++);
    translatePage(root, (h) => RU[h] ?? h);
    expect(root.innerHTML).toBe('<p>Читай <a href="/x"><b>эту</b> страницу</a> сейчас</p>');
    expect(root.querySelector('a')).toBe(link);
    link.dispatchEvent(new Event('click'));
    expect(clicks).toBe(1);
  });

  it('gives the original back exactly', () => {
    const before = '<h1>Head</h1><p>Read <a href="/x"><b>this</b> page</a> now</p><ul><li>One</li></ul>';
    const root = body(before);
    const journal = translatePage(root, (h) => 'ПЕРЕВОД:' + h.replace(/<(\/?)(\w+)([^>]*)>/g, '<$1$2$3>'));
    expect(root.innerHTML).not.toBe(before);
    restore(journal);
    expect(root.innerHTML).toBe(before);
  });

  it('keeps an image or code the engine dropped', () => {
    const root = body('<p>Text <code>x</code> and <img src="a.png"> end</p>');
    translatePage(root, () => 'Текст и конец');
    expect(root.querySelector('code')).not.toBeNull();
    expect(root.querySelector('img')).not.toBeNull();
  });

  it('keeps the words when the engine returns tags it made up', () => {
    const root = body('<p>Text here</p>');
    translatePage(root, () => '<i>Текст</i> тут');
    expect(root.textContent).toBe('Текст тут');
  });

  it('keeps a link the engine split over several words on its longest piece (ps.btl.gov.il, 08.12)', () => {
    const root = body('<p>Check your status, <a href="/x">view and declare your status.</a></p>');
    const link = root.querySelector('a')!;
    translatePage(root, () => '<a data-t="0">Вы можете</a> проверить <a data-t="0">свой</a> статус, <a data-t="0">для просмотра и заявления о статусе.</a>');
    expect(root.textContent).toBe('Вы можете проверить свой статус, для просмотра и заявления о статусе.');
    expect(root.querySelectorAll('a')).toHaveLength(1);
    expect(root.querySelector('a')).toBe(link);
    expect(link.textContent).toBe('для просмотра и заявления о статусе.');
  });

  it('copies elements for the bilingual block instead of moving them', () => {
    const root = body('<p>Read <a href="/x">this</a></p>');
    const link = root.querySelector('a')!;
    const { html, refs } = toHtml(collectUnits(root)[0].nodes);
    const out = buildNodes(html.replace('Read', 'Читай').replace('this', 'это'), refs, false, new Map());
    const copy = document.createElement('div');
    copy.append(...out);
    expect(copy.textContent).toBe('Читай это');
    expect(copy.querySelector('a')).not.toBe(link);
    expect(root.querySelector('a')).toBe(link); // the page is untouched
  });

  it('translates a unit of a container that mixes text and blocks in place', () => {
    const root = body('<div>Lead in<p>Inside</p>Tail out</div>');
    translatePage(root, (h) => ({ 'Lead in': 'Начало', Inside: 'Внутри', 'Tail out': 'Конец' })[h] ?? h);
    expect(root.innerHTML).toBe('<div>Начало<p>Внутри</p>Конец</div>');
  });
});

describe('buttons and text from CSS (Bituah Leumi, 07.12)', () => {
  it('translates a button label as a unit of its own, the button stays a placeholder around it', () => {
    const got = units('<p>לחצו <button id="b"><span class="label">כניסה</span></button> כדי להיכנס</p><div><button id="c">שלחו לי קוד</button></div>');
    const html = got.map((u) => toHtml(u.nodes).html);
    expect(html[0]).toBe('לחצו <span data-t="0"></span> כדי להיכנס');
    expect(got.map((u) => (u.parent as Element).id || (u.parent as Element).tagName)).toEqual(['P', 'b', 'c']);
    expect(html[1]).toBe('<span data-t="0">כניסה</span>');
  });

  it('reads CSS content made of strings only', () => {
    expect(contentText('"פעולות באתר"')).toBe('פעולות באתר');
    expect(contentText('"a" "b"')).toBe('ab');
    expect(contentText('"\\"x\\""')).toBe('"x"');
    expect(contentText('"\\5d0 "')).toBe('א');
    expect(contentText('none')).toBeNull();
    expect(contentText('counter(item) ". "')).toBeNull();
    expect(contentText('attr(title)')).toBeNull();
  });
});

describe('web components (shadow DOM, morning tax-authority 13.12)', () => {
  function app(): HTMLElement {
    const root = body('<p>שלום</p><tax-app><span slot="x">תווית</span></tax-app>');
    const host = root.querySelector('tax-app')!;
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = '<style>.a{color:red}</style><h1>רשות המסים</h1><div><p>הרשאה <b>פעילה</b></p><button title="חידוש">חידוש הרשאה</button></div><inner-card></inner-card>';
    sr.querySelector('inner-card')!.attachShadow({ mode: 'open' }).innerHTML = '<p>ביטול ההרשאה</p>';
    return root;
  }

  it('finds the text a web component draws in its shadow root, nested ones too', () => {
    const texts = collectUnits(app()).map((u) => toHtml(u.nodes).text);
    expect(texts).toEqual(expect.arrayContaining(['שלום', 'רשות המסים', 'הרשאה פעילה', 'חידוש הרשאה', 'ביטול ההרשאה', 'תווית']));
    expect(texts.some((t) => t.includes('color'))).toBe(false); // the shadow style is not text
  });

  it('finds attributes and shadow roots inside web components', () => {
    const root = app();
    expect(collectAttrs(root).map((a) => a.el.getAttribute(a.attr))).toEqual(['חידוש']);
    expect(shadowRoots(root)).toHaveLength(2);
  });

  it('climbs from the top of a shadow tree to its host', () => {
    const host = app().querySelector('tax-app')!;
    expect(parentOrHost(host.shadowRoot!.querySelector('h1')!)).toBe(host);
  });
});
