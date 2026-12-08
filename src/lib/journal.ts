// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The translation journal (Igor 08.12): what was translated on each site, Hebrew → English and
// English → Russian separately, so a site's translation can be fixed later (glossary, rules).
// It stays in the extension's IndexedDB on this computer; the settings page downloads or clears it.

import { JOURNAL, openDb, req } from './store';

export interface JournalEntry {
  /** site, source language and original text: the same text on the same site is one entry */
  key: string;
  /** the host name, as the address bar shows it */
  site: string;
  /** the page it was last seen on, without the query and fragment */
  page: string;
  source: 'he' | 'en';
  /** where the text came from on the page */
  kind: 'page' | 'attr' | 'selection';
  /** HTML (page blocks) or plain text */
  html: boolean;
  /** the original */
  src: string;
  /** Hebrew only: the English step, from the Hebrew → English model */
  en?: string;
  /** the Russian the page showed */
  ru: string;
  /** Hebrew only: which Hebrew → English model (entries before 0.5.0: tiny or big) */
  model?: string;
  /** ISO times: first and last seen, and how many times it was translated */
  first: string;
  last: string;
  count: number;
}

export type NewEntry = Omit<JournalEntry, 'key' | 'first' | 'last' | 'count'>;

export interface JournalSite { site: string; count: number; last: string }

let dbp: Promise<IDBDatabase> | null = null;
function db(factory?: IDBFactory): Promise<IDBDatabase> {
  if (factory) return open(factory);
  dbp ??= open().catch((e) => { dbp = null; throw e; });
  return dbp;
}
function open(factory: IDBFactory = indexedDB): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const o = openDb(factory);
    o.onerror = () => reject(o.error);
    o.onsuccess = () => {
      const d = o.result;
      d.onversionchange = () => { d.close(); dbp = null; };
      resolve(d);
    };
  });
}

export const keyOf = (e: Pick<JournalEntry, 'site' | 'source' | 'src'>) => `${e.site}\n${e.source}\n${e.src}`;

/** The page address without the query and fragment: those can carry personal tokens. */
export function pageOf(url: string | undefined): { site: string; page: string } | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'file:') return null;
    return { site: u.hostname || 'file', page: u.origin + u.pathname };
  } catch {
    return null;
  }
}

/** Add what was just translated; a text already in the journal gets the new translation. */
export async function record(entries: NewEntry[], factory?: IDBFactory): Promise<void> {
  if (!entries.length) return;
  const d = await db(factory);
  const now = new Date().toISOString();
  await new Promise<void>((resolve, reject) => {
    const t = d.transaction(JOURNAL, 'readwrite');
    const s = t.objectStore(JOURNAL);
    for (const e of entries) {
      const key = keyOf(e);
      const get = s.get(key);
      get.onsuccess = () => {
        const old = get.result as JournalEntry | undefined;
        s.put({ ...e, key, first: old?.first ?? now, last: now, count: (old?.count ?? 0) + 1 } satisfies JournalEntry);
      };
    }
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

/** Sites in the journal, the most recent first. */
export async function sites(factory?: IDBFactory): Promise<JournalSite[]> {
  const all = (await req((await db(factory)).transaction(JOURNAL).objectStore(JOURNAL).getAll())) as JournalEntry[];
  const by = new Map<string, JournalSite>();
  for (const e of all) {
    const s = by.get(e.site) ?? { site: e.site, count: 0, last: '' };
    s.count++;
    if (e.last > s.last) s.last = e.last;
    by.set(e.site, s);
  }
  return [...by.values()].sort((a, b) => b.last.localeCompare(a.last));
}

/** Entries of one site, or of all sites, in the order they were first seen. */
export async function entries(site?: string, factory?: IDBFactory): Promise<JournalEntry[]> {
  const s = (await db(factory)).transaction(JOURNAL).objectStore(JOURNAL);
  const all = (await req(site ? s.index('site').getAll(site) : s.getAll())) as JournalEntry[];
  return all.sort((a, b) => a.first.localeCompare(b.first));
}

/** Clear one site, or the whole journal. */
export async function clear(site?: string, factory?: IDBFactory): Promise<void> {
  const d = await db(factory);
  await new Promise<void>((resolve, reject) => {
    const t = d.transaction(JOURNAL, 'readwrite');
    const s = t.objectStore(JOURNAL);
    if (!site) s.clear();
    else {
      const c = s.index('site').openKeyCursor(site);
      c.onsuccess = () => { const cur = c.result; if (cur) { s.delete(cur.primaryKey); cur.continue(); } };
    }
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

/** Tags out, for reading: the journal keeps the HTML as it went to the engine. */
export function plain(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

/** The file to download: one JSON array, every entry with its plain-text lines first. */
export function toFile(list: JournalEntry[]): string {
  return JSON.stringify(list.map((e) => ({
    site: e.site, page: e.page, source: e.source, kind: e.kind, model: e.model,
    he: e.source === 'he' ? plain(e.src) : undefined,
    en: e.source === 'he' ? (e.en !== undefined ? plain(e.en) : undefined) : plain(e.src),
    ru: plain(e.ru),
    ...(e.html ? { srcHtml: e.src, enHtml: e.en, ruHtml: e.ru } : {}),
    first: e.first, last: e.last, count: e.count,
  })), null, 1);
}
