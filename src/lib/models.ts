// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

import { sha256Hex } from './sha';
import type { FileStore } from './store';

/** One file of a model pair, as in the release's manifest.json (made by scripts/mirror.py). */
export type FileType = 'model' | 'lex' | 'vocab' | 'srcvocab' | 'trgvocab';
export interface ManifestFile {
  /** lex (the shortlist) is optional; a model has one shared vocab or a source and a target one */
  type: FileType;
  name: string;
  asset: string;
  size: number;
  sha256: string;
  url: string;
}
export interface ManifestPair {
  from: string;
  to: string;
  version: string;
  ship: boolean;
  license: string;
  /** another model for the same languages, offered beside the default one: "big" (OPUS-MT big he→en, 08.12) */
  variant?: string;
  /** engine settings that differ from Firefox's for its own models (gemm-precision, beam-size…) */
  config?: Record<string, string>;
  files: ManifestFile[];
}
export interface Manifest {
  schema: number;
  pairs: ManifestPair[];
}

export type PairStatus = 'none' | 'downloading' | 'installed' | 'error';
export type ErrorKind = 'network' | 'checksum' | 'storage' | 'cancelled';

/** What the Languages screen shows for one pair. */
export interface PairState {
  pair: string;
  from: string;
  to: string;
  variant?: string;
  license: string;
  /** version and size offered by the manifest (null when the manifest could not be read) */
  available: { version: string; size: number } | null;
  installedVersion: string | null;
  status: PairStatus;
  updateAvailable: boolean;
  progress?: { done: number; total: number };
  error?: { kind: ErrorKind; file?: string; message: string };
}
export interface ModelsState {
  manifest: 'ok' | 'loading' | 'error';
  manifestError?: string;
  pairs: PairState[];
}

const KNOWN: Record<string, { from: string; to: string; variant?: string }> = {
  heen: { from: 'he', to: 'en' },
  enru: { from: 'en', to: 'ru' },
};

/** The files of one installed pair, for the engine. */
export interface PairFiles {
  version: string;
  files: Partial<Record<FileType, ArrayBuffer>>;
  config?: Record<string, string>;
}

const TYPES: FileType[] = ['model', 'lex', 'vocab', 'srcvocab', 'trgvocab'];
/** A pair's files make a model: the model and either one vocab or a source and a target one; lex may be missing. */
function complete(types: string[]): boolean {
  const has = (t: string) => types.filter((x) => x === t).length === 1;
  if (types.some((t) => !TYPES.includes(t as FileType)) || new Set(types).size !== types.length || !has('model')) return false;
  return has('vocab') ? !types.includes('srcvocab') && !types.includes('trgvocab') : has('srcvocab') && has('trgvocab');
}

/** allowLocal: test builds serve models from http://127.0.0.1. */
export function parseManifest(json: unknown, allowLocal = false): Manifest {
  const m = json as Manifest;
  if (!m || m.schema !== 1 || !Array.isArray(m.pairs)) throw new Error('manifest: unknown format');
  for (const p of m.pairs) {
    if (!p.from || !p.to || !p.version || !Array.isArray(p.files) || !complete(p.files.map((f) => f.type))) throw new Error('manifest: bad pair');
    if (p.config !== undefined && (typeof p.config !== 'object' || Object.values(p.config).some((v) => typeof v !== 'string'))) throw new Error('manifest: bad config');
    for (const f of p.files) {
      if (!/^[0-9a-f]{64}$/.test(f.sha256) || !(f.size > 0) || !(/^https:\/\//.test(f.url) || (allowLocal && /^http:\/\/127\.0\.0\.1[:/]/.test(f.url)))) throw new Error('manifest: bad file ' + f.name);
    }
  }
  return m;
}

const key = (p: ManifestPair) => `${p.from}${p.to}:${p.variant ?? ''}`;
/**
 * The manifest from the network, plus the bundled pairs it has nothing for: the big Hebrew model
 * lives in its own release (models-v3-heen-big, 08.12), so the older release's manifest does not
 * list it, and reading that one must not take it away.
 */
export function withBundled(net: Manifest, bundled?: Manifest): Manifest {
  if (!bundled) return net;
  const have = new Set(net.pairs.map(key));
  return { ...net, pairs: [...net.pairs, ...bundled.pairs.filter((p) => !have.has(key(p)))] };
}

/** Compare versions like "2.1" and "10.0" numerically, part by part. */
export function newer(a: string, b: string): boolean {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0, y = pb[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Downloads, checks and keeps model pairs (F17–F20). Lives in the offscreen document so a
 * download goes on when the settings page is closed. Every file is checked by size and SHA-256
 * before it is kept; a mismatch removes what was downloaded for that pair (F19). A new version
 * replaces the old one only after all its files passed the check (F20).
 */
export class ModelManager {
  private manifest: Manifest | null = null;
  private manifestState: ModelsState['manifest'] = 'loading';
  private manifestError?: string;
  private live = new Map<string, { ctrl: AbortController; done: number; total: number }>();
  private errors = new Map<string, PairState['error']>();
  private installed = new Map<string, string>();
  /** the manifest came from the network in this session (not the copy inside the package) */
  private fresh = false;

  /**
   * bundled: the manifest shipped inside the package. With it the extension knows versions and
   * sizes without going online; the network is used only after a click (P1).
   */
  constructor(
    private store: FileStore,
    private manifestUrl: string,
    private onChange: (s: ModelsState) => void = () => {},
    private fetchFn: Fetch = (u, i) => fetch(u, i),
    private bundled?: Manifest,
    private allowLocal = false,
  ) {}

  async init(): Promise<void> {
    for (const rec of await this.store.listInstalled()) {
      // a pair this version no longer offers (OPUS-MT big, removed 08.12: heavy and slow) is deleted
      if (!(rec.pair in KNOWN)) {
        for (const a of Object.values(rec.assets)) await this.store.deleteFile(a);
        await this.store.deleteInstalled(rec.pair);
        continue;
      }
      this.installed.set(rec.pair, rec.version);
    }
    if (this.bundled) {
      this.manifest = this.bundled;
      this.manifestState = 'ok';
      this.emit();
    } else {
      await this.refreshManifest();
    }
  }

  private refreshing: Promise<void> | null = null;
  /** Read the manifest from the network; calls made while one is running share it. */
  refreshManifest(): Promise<void> {
    this.refreshing ??= this.readManifest().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  private async readManifest(): Promise<void> {
    this.manifestState = 'loading';
    this.emit();
    try {
      const r = await this.fetchFn(this.manifestUrl, { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      this.manifest = withBundled(parseManifest(await r.json(), this.allowLocal), this.bundled);
      this.manifestState = 'ok';
      this.fresh = true;
      this.manifestError = undefined;
    } catch (e) {
      this.manifestState = 'error';
      this.manifestError = String((e as Error).message ?? e);
    }
    this.emit();
  }

  /** The pair to offer: the newest shipped version in the manifest. */
  private offer(pair: string): ManifestPair | undefined {
    const k = KNOWN[pair];
    return this.manifest?.pairs
      .filter((p) => p.ship && p.from === k.from && p.to === k.to && (p.variant ?? '') === (k.variant ?? ''))
      .sort((a, b) => (newer(a.version, b.version) ? -1 : 1))[0];
  }

  state(): ModelsState {
    const pairs = Object.keys(KNOWN).map((pair): PairState => {
      const k = KNOWN[pair];
      const offer = this.offer(pair);
      const inst = this.installed.get(pair) ?? null;
      const live = this.live.get(pair);
      const error = this.errors.get(pair);
      return {
        pair, from: k.from, to: k.to,
        ...(k.variant ? { variant: k.variant } : {}),
        license: offer?.license ?? 'MPL-2.0',
        available: offer ? { version: offer.version, size: offer.files.reduce((s, f) => s + f.size, 0) } : null,
        installedVersion: inst,
        status: live ? 'downloading' : error ? 'error' : inst ? 'installed' : 'none',
        // any other offered version replaces the installed one: newer, or an older one we chose to ship (07.12: en→ru 2.0 instead of 2.1)
        updateAvailable: !!(inst && offer && offer.version !== inst),
        ...(live ? { progress: { done: live.done, total: live.total } } : {}),
        ...(error ? { error } : {}),
      };
    });
    return { manifest: this.manifestState, manifestError: this.manifestError, pairs };
  }

  private emit() { this.onChange(this.state()); }

  isInstalled(pair: string): boolean { return this.installed.has(pair); }

  /** Download (or update to) the offered version of a pair. Resolves when finished or failed. */
  async download(pair: string): Promise<void> {
    if (this.live.has(pair)) return;
    if (!this.fresh) await this.refreshManifest();
    const offer = this.offer(pair);
    if (!offer) {
      this.errors.set(pair, { kind: 'network', message: 'Список языков недоступен' });
      return this.emit();
    }
    const ctrl = new AbortController();
    const total = offer.files.reduce((s, f) => s + f.size, 0);
    const job = { ctrl, done: 0, total };
    this.live.set(pair, job);
    this.errors.delete(pair);
    this.emit();
    const kept: string[] = [];
    let lastEmit = 0;
    try {
      for (const f of offer.files) {
        // a file already kept with the right hash (an earlier, interrupted download) is not fetched again
        const have = await this.store.getFile(f.asset);
        if (have && have.byteLength === f.size && (await sha256Hex(have)) === f.sha256) {
          job.done += f.size;
          kept.push(f.asset);
          continue;
        }
        let r: Response;
        try {
          r = await this.fetchFn(f.url, { signal: ctrl.signal });
          if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
        } catch (e) {
          throw ctrl.signal.aborted ? new Fail('cancelled', f.name, 'Отменено') : new Fail('network', f.name, String((e as Error).message ?? e));
        }
        const buf = new Uint8Array(f.size);
        let at = 0;
        const reader = r.body.getReader();
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (at + value.length > f.size) throw new Fail('checksum', f.name, 'Файл больше ожидаемого');
            buf.set(value, at);
            at += value.length;
            job.done += value.length;
            if (Date.now() - lastEmit > 200) { lastEmit = Date.now(); this.emit(); }
          }
        } catch (e) {
          if (e instanceof Fail) throw e;
          throw ctrl.signal.aborted ? new Fail('cancelled', f.name, 'Отменено') : new Fail('network', f.name, String((e as Error).message ?? e));
        }
        if (at !== f.size || (await sha256Hex(buf)) !== f.sha256) throw new Fail('checksum', f.name, 'Контрольная сумма не совпала');
        try {
          await this.store.putFile(f.asset, buf.buffer);
        } catch (e) {
          throw new Fail('storage', f.name, String((e as Error).message ?? e));
        }
        kept.push(f.asset);
      }
      const old = await this.store.getInstalled(pair);
      await this.store.putInstalled({
        pair, version: offer.version, installedAt: new Date().toISOString(),
        assets: Object.fromEntries(offer.files.map((f) => [f.type, f.asset])),
        ...(offer.config ? { config: offer.config } : {}),
      });
      this.installed.set(pair, offer.version);
      if (old && old.version !== offer.version) {
        for (const a of Object.values(old.assets)) if (!kept.includes(a)) await this.store.deleteFile(a);
      }
    } catch (e) {
      const fail = e instanceof Fail ? e : new Fail('storage', undefined, String(e));
      // F19: a file that failed the check is not kept; a cancelled or broken download keeps
      // only whole, checked files, so «Повторить» (Retry) continues from the next file
      if (fail.kind === 'checksum') {
        for (const a of kept) if (!(await this.isAssetOfInstalled(a))) await this.store.deleteFile(a);
      }
      if (fail.kind !== 'cancelled') this.errors.set(pair, { kind: fail.kind, file: fail.file, message: fail.message });
    } finally {
      this.live.delete(pair);
      this.emit();
    }
  }

  private async isAssetOfInstalled(asset: string): Promise<boolean> {
    for (const rec of await this.store.listInstalled()) if (Object.values(rec.assets).includes(asset)) return true;
    return false;
  }

  cancel(pair: string): void {
    this.live.get(pair)?.ctrl.abort();
  }

  async remove(pair: string): Promise<void> {
    this.cancel(pair);
    const rec = await this.store.getInstalled(pair);
    if (rec) for (const a of Object.values(rec.assets)) await this.store.deleteFile(a);
    await this.store.deleteInstalled(pair);
    this.installed.delete(pair);
    this.errors.delete(pair);
    this.emit();
  }

  /** The files of an installed pair, for the engine. */
  async files(pair: string): Promise<PairFiles | null> {
    const rec = await this.store.getInstalled(pair);
    if (!rec) return null;
    const files: PairFiles['files'] = {};
    for (const [t, asset] of Object.entries(rec.assets)) {
      const d = await this.store.getFile(asset);
      if (!d) throw new Error(`model file missing: ${asset}`);
      files[t as FileType] = d;
    }
    return { version: rec.version, files, ...(rec.config ? { config: rec.config } : {}) };
  }
}

class Fail extends Error {
  constructor(public kind: ErrorKind, public file: string | undefined, message: string) {
    super(message);
  }
}
