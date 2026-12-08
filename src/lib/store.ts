// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/** What is installed for one model pair. */
export interface Installed {
  pair: string;
  version: string;
  /** file type (model, lex, vocab) → asset name in the files store */
  assets: Record<string, string>;
  installedAt: string;
  /** engine settings of this model, when the manifest gave any */
  config?: Record<string, string>;
}

/** Model files and their bookkeeping, in the extension's IndexedDB. */
export interface FileStore {
  putFile(asset: string, data: ArrayBuffer): Promise<void>;
  getFile(asset: string): Promise<ArrayBuffer | undefined>;
  deleteFile(asset: string): Promise<void>;
  listFiles(): Promise<string[]>;
  getInstalled(pair: string): Promise<Installed | undefined>;
  putInstalled(rec: Installed): Promise<void>;
  deleteInstalled(pair: string): Promise<void>;
  listInstalled(): Promise<Installed[]>;
}

const DB = 'tirgum';
const FILES = 'files';
const INSTALLED = 'installed';

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export function openStore(factory: IDBFactory = indexedDB): Promise<FileStore> {
  return new Promise((resolve, reject) => {
    const open = factory.open(DB, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      db.createObjectStore(FILES);
      db.createObjectStore(INSTALLED, { keyPath: 'pair' });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = (name: string, mode: IDBTransactionMode = 'readonly') => db.transaction(name, mode).objectStore(name);
      const done = async (r: IDBRequest) => { await req(r); };
      resolve({
        putFile: (a, d) => done(tx(FILES, 'readwrite').put(d, a)),
        getFile: (a) => req(tx(FILES).get(a)),
        deleteFile: (a) => done(tx(FILES, 'readwrite').delete(a)),
        listFiles: async () => (await req(tx(FILES).getAllKeys())).map(String),
        getInstalled: (p) => req(tx(INSTALLED).get(p)),
        putInstalled: (r) => done(tx(INSTALLED, 'readwrite').put(r)),
        deleteInstalled: (p) => done(tx(INSTALLED, 'readwrite').delete(p)),
        listInstalled: () => req(tx(INSTALLED).getAll()),
      });
    };
  });
}
