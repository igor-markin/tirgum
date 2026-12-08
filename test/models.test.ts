import { IDBFactory } from 'fake-indexeddb';
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { ModelManager, newer, parseManifest, withBundled, type ModelsState } from '../src/lib/models';
import { openStore, type FileStore } from '../src/lib/store';

const bytes = (s: string) => new TextEncoder().encode(s);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

type RelPair = { from: string; to: string; version: string; ship?: boolean; data?: Record<string, string>; variant?: string; types?: string[]; config?: Record<string, string> };
function makeRelease(pairs: RelPair[]) {
  const files = new Map<string, Uint8Array>();
  const manifest = {
    schema: 1,
    pairs: pairs.map((p) => ({
      from: p.from, to: p.to, version: p.version, ship: p.ship ?? true, license: 'MPL-2.0',
      ...(p.variant ? { variant: p.variant } : {}),
      ...(p.config ? { config: p.config } : {}),
      files: (p.types ?? ['lex', 'model', 'vocab']).map((t) => {
        const tag = `${p.from}${p.to}${p.variant ? '-' + p.variant : ''}-${p.version}`;
        const content = bytes(p.data?.[t] ?? `${tag}-${t}-`.repeat(50));
        const asset = `${tag}-${t}.bin`;
        files.set(asset, content);
        return { type: t, name: `${t}.bin`, asset, size: content.length, sha256: sha(content), url: `https://example.test/${asset}` };
      }),
    })),
  };
  return { manifest, files };
}

function fetcher(rel: ReturnType<typeof makeRelease>, opts: { corrupt?: string; fail?: string; calls?: string[] } = {}) {
  return async (url: string, init?: RequestInit) => {
    opts.calls?.push(url);
    if (url.endsWith('manifest.json')) return new Response(JSON.stringify(rel.manifest));
    const asset = url.split('/').pop()!;
    if (opts.fail === asset) throw new TypeError('Failed to fetch');
    let body = rel.files.get(asset);
    if (!body) return new Response('nope', { status: 404 });
    if (opts.corrupt === asset) { body = body.slice(); body[0] ^= 1; }
    if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    return new Response(body as Uint8Array<ArrayBuffer>);
  };
}

let store: FileStore;
beforeEach(async () => {
  store = await openStore(new IDBFactory());
});

describe('manifest', () => {
  it('accepts the format mirror.py writes and rejects broken ones', () => {
    const { manifest } = makeRelease([{ from: 'he', to: 'en', version: '1.0' }]);
    expect(parseManifest(manifest).pairs).toHaveLength(1);
    expect(() => parseManifest({ schema: 2, pairs: [] })).toThrow();
    const bad = structuredClone(manifest); bad.pairs[0].files[0].sha256 = 'x';
    expect(() => parseManifest(bad)).toThrow();
  });
  it('takes a model without lex and with a source and a target vocab (OPUS-MT big), and nothing incomplete', () => {
    const ok = makeRelease([{ from: 'he', to: 'en', version: '1.0', variant: 'big', types: ['model', 'srcvocab', 'trgvocab'], config: { 'gemm-precision': 'int8shift' } }]);
    expect(parseManifest(ok.manifest).pairs[0]).toMatchObject({ variant: 'big', config: { 'gemm-precision': 'int8shift' } });
    for (const types of [['model', 'srcvocab'], ['lex', 'vocab'], ['model', 'vocab', 'srcvocab', 'trgvocab'], ['model', 'vocab', 'vocab'], ['model', 'vocab', 'readme']]) {
      expect(() => parseManifest(makeRelease([{ from: 'he', to: 'en', version: '1.0', types }]).manifest)).toThrow();
    }
    const badConfig = makeRelease([{ from: 'he', to: 'en', version: '1.0', config: { 'beam-size': 4 as unknown as string } }]);
    expect(() => parseManifest(badConfig.manifest)).toThrow();
  });
  it('keeps bundled pairs the network manifest has nothing for (the big model is in its own release)', () => {
    const net = parseManifest(makeRelease([{ from: 'he', to: 'en', version: '1.1' }]).manifest);
    const bundled = parseManifest(makeRelease([
      { from: 'he', to: 'en', version: '1.0' },
      { from: 'he', to: 'en', version: '1.0', variant: 'big', types: ['model', 'srcvocab', 'trgvocab'] },
    ]).manifest);
    expect(withBundled(net, bundled).pairs.map((p) => [p.version, p.variant ?? ''])).toEqual([['1.1', ''], ['1.0', 'big']]);
    expect(withBundled(net).pairs).toHaveLength(1);
  });
  it('compares versions numerically', () => {
    expect(newer('2.1', '2.0')).toBe(true);
    expect(newer('10.0', '9.9')).toBe(true);
    expect(newer('2.0', '2.0')).toBe(false);
  });
});

describe('ModelManager', () => {
  it('offers only shipped pairs, the newest version, with sizes', async () => {
    const rel = makeRelease([
      { from: 'he', to: 'en', version: '1.0' },
      { from: 'en', to: 'ru', version: '2.1' },
      { from: 'en', to: 'ru', version: '2.0', ship: false },
    ]);
    const m = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(rel));
    await m.init();
    const s = m.state();
    expect(s.manifest).toBe('ok');
    expect(s.pairs.map((p) => [p.pair, p.available?.version, p.status])).toEqual([['heen', '1.0', 'none'], ['enru', '2.1', 'none'], ['heen-big', undefined, 'none']]);
  });

  it('downloads, checks and installs a pair (F18, F19)', async () => {
    const rel = makeRelease([{ from: 'he', to: 'en', version: '1.0' }, { from: 'en', to: 'ru', version: '2.1' }]);
    const states: ModelsState[] = [];
    const m = new ModelManager(store, 'https://example.test/manifest.json', (s) => states.push(s), fetcher(rel));
    await m.init();
    await m.download('heen');
    expect(m.state().pairs[0]).toMatchObject({ status: 'installed', installedVersion: '1.0' });
    expect(states.some((s) => s.pairs[0].status === 'downloading')).toBe(true);
    const f = await m.files('heen');
    expect(new TextDecoder().decode(f!.files.model)).toContain('heen-1.0-model');
    expect((await store.listFiles()).sort()).toEqual(['heen-1.0-lex.bin', 'heen-1.0-model.bin', 'heen-1.0-vocab.bin']);
  });

  it('offers the big Hebrew model only as its own pair, and keeps its files and settings (08.12)', async () => {
    const rel = makeRelease([
      { from: 'he', to: 'en', version: '1.0' },
      { from: 'he', to: 'en', version: '2022.3', variant: 'big', types: ['model', 'srcvocab', 'trgvocab'], config: { 'gemm-precision': 'int8shift' } },
    ]);
    const m = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(rel));
    await m.init();
    const byPair = Object.fromEntries(m.state().pairs.map((p) => [p.pair, p]));
    expect(byPair.heen.available?.version).toBe('1.0');
    expect(byPair['heen-big']).toMatchObject({ variant: 'big', available: { version: '2022.3' } });
    await m.download('heen-big');
    expect(m.isInstalled('heen-big')).toBe(true);
    expect(m.isInstalled('heen')).toBe(false);
    const f = await m.files('heen-big');
    expect(Object.keys(f!.files).sort()).toEqual(['model', 'srcvocab', 'trgvocab']);
    expect(f!.config).toEqual({ 'gemm-precision': 'int8shift' });
    await m.remove('heen-big');
    expect(await store.listFiles()).toEqual([]);
  });

  it('removes downloaded files and reports the file when a checksum does not match (F19)', async () => {
    const rel = makeRelease([{ from: 'he', to: 'en', version: '1.0' }]);
    const m = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(rel, { corrupt: 'heen-1.0-vocab.bin' }));
    await m.init();
    await m.download('heen');
    const p = m.state().pairs[0];
    expect(p.status).toBe('error');
    expect(p.error).toMatchObject({ kind: 'checksum', file: 'vocab.bin' });
    expect(await store.listFiles()).toEqual([]);
    expect(p.installedVersion).toBeNull();
  });

  it('keeps whole checked files after a network error and does not fetch them again', async () => {
    const rel = makeRelease([{ from: 'he', to: 'en', version: '1.0' }]);
    const m1 = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(rel, { fail: 'heen-1.0-vocab.bin' }));
    await m1.init();
    await m1.download('heen');
    expect(m1.state().pairs[0].error?.kind).toBe('network');
    expect((await store.listFiles()).sort()).toEqual(['heen-1.0-lex.bin', 'heen-1.0-model.bin']);
    const calls: string[] = [];
    const m2 = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(rel, { calls }));
    await m2.init();
    await m2.download('heen');
    expect(m2.state().pairs[0].status).toBe('installed');
    expect(calls.filter((c) => !c.endsWith('manifest.json'))).toEqual(['https://example.test/heen-1.0-vocab.bin']);
  });

  it('updates only by request and removes the old version after the new one passed (F20)', async () => {
    const v1 = makeRelease([{ from: 'en', to: 'ru', version: '2.0' }]);
    const m1 = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(v1));
    await m1.init();
    await m1.download('enru');
    const v2 = makeRelease([{ from: 'en', to: 'ru', version: '2.1' }]);
    const m2 = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(v2));
    await m2.init();
    const p = m2.state().pairs.find((x) => x.pair === 'enru')!;
    expect(p).toMatchObject({ installedVersion: '2.0', updateAvailable: true, status: 'installed' });
    await m2.download('enru');
    expect(m2.state().pairs.find((x) => x.pair === 'enru')).toMatchObject({ installedVersion: '2.1', updateAvailable: false });
    expect((await store.listFiles()).every((a) => a.startsWith('enru-2.1'))).toBe(true);
  });

  it('offers to replace a version the mirror no longer ships, even with an older one (07.12: en→ru 2.0)', async () => {
    const was = makeRelease([{ from: 'en', to: 'ru', version: '2.1' }]);
    const m1 = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(was));
    await m1.init();
    await m1.download('enru');
    const now = makeRelease([{ from: 'en', to: 'ru', version: '2.0' }]);
    const m2 = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(now));
    await m2.init();
    expect(m2.state().pairs.find((x) => x.pair === 'enru')).toMatchObject({ installedVersion: '2.1', updateAvailable: true });
    await m2.download('enru');
    expect(m2.state().pairs.find((x) => x.pair === 'enru')).toMatchObject({ installedVersion: '2.0', updateAvailable: false });
    expect((await store.listFiles()).every((a) => a.startsWith('enru-2.0'))).toBe(true);
  });

  it('a failed update keeps the old version working', async () => {
    const v1 = makeRelease([{ from: 'en', to: 'ru', version: '2.0' }]);
    const m1 = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(v1));
    await m1.init();
    await m1.download('enru');
    const v2 = makeRelease([{ from: 'en', to: 'ru', version: '2.1' }]);
    const m2 = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(v2, { corrupt: 'enru-2.1-model.bin' }));
    await m2.init();
    await m2.download('enru');
    expect(m2.state().pairs.find((x) => x.pair === 'enru')).toMatchObject({ installedVersion: '2.0', status: 'error' });
    expect(await m2.files('enru')).not.toBeNull();
  });

  it('removes a pair (F17)', async () => {
    const rel = makeRelease([{ from: 'he', to: 'en', version: '1.0' }]);
    const m = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(rel));
    await m.init();
    await m.download('heen');
    await m.remove('heen');
    expect(m.state().pairs[0]).toMatchObject({ status: 'none', installedVersion: null });
    expect(await store.listFiles()).toEqual([]);
  });

  it('reports a manifest that cannot be fetched', async () => {
    const m = new ModelManager(store, 'https://example.test/manifest.json', undefined, async () => { throw new TypeError('Failed to fetch'); });
    await m.init();
    expect(m.state().manifest).toBe('error');
  });

  it('with the bundled manifest makes no request until a download (P1), then reads the fresh one', async () => {
    const old = makeRelease([{ from: 'en', to: 'ru', version: '2.0' }]);
    const now = makeRelease([{ from: 'en', to: 'ru', version: '2.1' }]);
    const calls: string[] = [];
    const m = new ModelManager(store, 'https://example.test/manifest.json', undefined, fetcher(now, { calls }), parseManifest(old.manifest));
    await m.init();
    expect(calls).toEqual([]);
    expect(m.state().pairs.find((p) => p.pair === 'enru')!.available).toMatchObject({ version: '2.0' });
    await m.download('enru');
    expect(calls[0]).toBe('https://example.test/manifest.json');
    expect(m.state().pairs.find((p) => p.pair === 'enru')).toMatchObject({ installedVersion: '2.1', status: 'installed' });
  });

  it('accepts local http addresses only in test builds', () => {
    const { manifest } = makeRelease([{ from: 'he', to: 'en', version: '1.0' }]);
    for (const f of manifest.pairs[0].files) f.url = 'http://127.0.0.1:8765/' + f.asset;
    expect(() => parseManifest(manifest)).toThrow();
    expect(parseManifest(manifest, true).pairs).toHaveLength(1);
  });
});
