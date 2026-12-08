import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { clear, entries, pageOf, plain, record, sites, toFile, type NewEntry } from '../src/lib/journal';
import { openStore } from '../src/lib/store';

const he = (src: string, site = 'www.btl.gov.il'): NewEntry => ({
  site, page: `https://${site}/a`, source: 'he', kind: 'page', html: true, src, en: `<b>en ${src}</b>`, ru: `<b>ru ${src}</b>`, model: 'tiny',
});

describe('journal', () => {
  it('keeps one entry per text and site, counts repeats', async () => {
    const f = new IDBFactory();
    await record([he('שלום'), he('תודה'), he('שלום', 'www.gov.il')], f);
    await record([{ ...he('שלום'), ru: 'новый' }], f);
    const btl = await entries('www.btl.gov.il', f);
    expect(btl.map((e) => [e.src, e.count, e.ru])).toEqual([['שלום', 2, 'новый'], ['תודה', 1, '<b>ru תודה</b>']]);
    expect((await sites(f)).map((s) => [s.site, s.count]).sort()).toEqual([['www.btl.gov.il', 2], ['www.gov.il', 1]]);
    await clear('www.btl.gov.il', f);
    expect((await entries(undefined, f)).map((e) => e.site)).toEqual(['www.gov.il']);
    await clear(undefined, f);
    expect(await sites(f)).toEqual([]);
  });

  it('upgrades a version 1 database without losing installed models', async () => {
    const f = new IDBFactory();
    await new Promise<void>((resolve) => {
      const o = f.open('tirgum', 1);
      o.onupgradeneeded = () => {
        o.result.createObjectStore('files');
        o.result.createObjectStore('installed', { keyPath: 'pair' }).put({ pair: 'enru', version: '1', assets: {}, installedAt: 'x' });
      };
      o.onsuccess = () => { o.result.close(); resolve(); };
    });
    const store = await openStore(f);
    expect((await store.listInstalled()).map((i) => i.pair)).toEqual(['enru']);
    await record([he('א')], f);
    expect(await entries(undefined, f)).toHaveLength(1);
  });

  it('drops the query and fragment of the page address', () => {
    expect(pageOf('https://ps.btl.gov.il/x/y?token=123#a')).toEqual({ site: 'ps.btl.gov.il', page: 'https://ps.btl.gov.il/x/y' });
    expect(pageOf('chrome://extensions')).toBeNull();
    expect(pageOf(undefined)).toBeNull();
  });

  it('writes a file with plain text first', () => {
    const [row] = JSON.parse(toFile([{ ...he('<i>שלום</i> &amp; כן'), key: 'k', first: 'a', last: 'b', count: 1 }]));
    expect(row.he).toBe('שלום & כן');
    expect(row.en).toBe('en <i>שלום</i> & כן'.replace(/<[^>]*>/g, ''));
    expect(row.srcHtml).toBe('<i>שלום</i> &amp; כן');
    expect(plain('a&nbsp;<br>b')).toBe('a b');
  });
});
