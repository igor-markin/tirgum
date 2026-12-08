# Tirgum: offline translator for Chrome

Chrome extension that translates web pages and selected text from Hebrew and English to Russian
entirely on the device, with Mozilla's open translation models and the same Bergamot engine build
that Firefox ships. No cloud, no telemetry. Its interface is in Russian, for the Russian speakers in
Israel it is made for; a glossary of Israeli government terms and a fit for menus that grow longer
in Russian are tuned to the sites they use. Licence: MPL-2.0.

## Install (unpacked, for yourself)

```
git clone https://github.com/igor-markin/tirgum && cd tirgum
npm ci && npm run build
```

Chrome → `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → choose
`dist/extension`. The first-run page opens by itself: download the languages (69.3 MB from the
public model mirror `igor-markin/tirgum-models`) and, if you want the button next to selected text,
allow access to all sites. After `git pull && npm run build` press **Reload** on the extension card.

## Chrome Web Store

`npm run pack` builds `dist/tirgum-<version>.zip`. Listing texts, privacy policy, permission
justifications and screenshots are in [`store/`](store/README.md).

## Hebrew model switch (08.12)

Hebrew → English can run on Mozilla's tiny model (default) or on OPUS-MT big (Helsinki-NLP,
CC-BY 4.0), which keeps the meaning better and is slower. Settings → Языки → «Модель для иврита»
downloads the big one and chooses it; the popup switches between the two on a Hebrew page and
translates the page again, to compare. The big model is a pair of its own in the mirror's manifest
(`"variant": "big"`): no shortlist, a source and a target vocab (`srcvocab`, `trgvocab`), its own
engine settings in `config`. An engine keeps one Hebrew model at a time. The big model is in its own release
`models-v3-heen-big` of the mirror, so it is bundled in `models/manifest.json` and kept when the older
release's manifest is read (`withBundled`); its attribution goes into NOTICE.txt
(`models/NOTICE-heen-big.txt`). The end-to-end tests use a stand-in built from the tiny files
(`e2e/server.mjs`); `BIG_DIR=<dir> node bench/page.mjs --model big` measures the real one.

Whole news page (`bench/pages/news-he.html`, 23 blocks), cloud Chromium on 4 cores, two runs each,
08.12: tiny with 1/2/3 engines 4.1 / 2.8, 2.9 / 1.8, 1.9 / 0.8 s; big 24.8 / 20.7, 13.9 / 12.6,
10.0 / 8.6 s. The big model is about 7–10 times slower; its file is 240 MB, and an engine with it grows
to about 1.1 GB of WebAssembly memory (see Memory below).

## Stage 3: whole-page translation

| Path | What |
|---|---|
| `src/content/page.ts` | Finds the page's units, sends what is on screen first, follows new content (F1–F4, F10). |
| `src/content/page/units.ts` | What is translated and what the engine receives: inline markup goes as tags with an id (A3, F7, F9). |
| `src/content/page/apply.ts` | Puts the translation back into the page's own elements, and brings the original back exactly (F5, F7). |
| `src/content/page/tooltip.ts` | The original text on hover in the «Замена» (Replace) mode (F5). |
| `src/popup/` | The extension window: the main button, how far it got, how the translation shows (F1, F6, F10). |
| `src/offscreen/pool.ts` | The engines: one by default, stopped after 3 minutes without work; a selection goes before a page, and Stop drops only that tab's queued work. |
| `bench/page.mjs` | How long the first screen takes with 1, 2 or 3 engines, in the real extension. |
| `bench/memory.mjs` | How much memory the extension's process takes with N engines, after a page and after the engines idle (Linux). |

First screen of a Hebrew news page (23 blocks), cloud Chromium 158 on 4 cores, two runs each:
one engine 3.1 / 2.2 s, two engines 1.6 / 1.1 s, three engines 1.6 / 0.8 s.

Memory (08.12, `bench/memory.mjs`, the same page, cloud Chromium on 4 cores, private memory of the
extension's process). Every engine has its own WebAssembly memory, which only grows: 1134 MB with
the big Hebrew model, 348 MB with tiny. Brave showed 3.3 GB on the M5 with three engines, so since
0.4.3 there is one engine (Igor 08.12), and an engine is stopped after 3 minutes without work.

| Build | Engines | After the page | After the idle stop (5 s in the test) | Whole page |
|---|---|---|---|---|
| 0.4.2, big | 3 | 3762 MB | stays | 13.2 s |
| 0.4.3, big | 1 | 1171 MB | 60 MB | 28.6 s |
| 0.4.3, tiny | 1 | 411 MB | 99 MB | 3.6 s |

## Stage 2: selected text and languages

| Path | What |
|---|---|
| `src/background/` | Service worker: context menu (F12), registers the selection script only with access to all sites (F13, P5), opens first run (F23). |
| `src/offscreen/`, `src/engine/` | Offscreen document with the engine in a Web Worker (A1), Hebrew through English (A2). |
| `src/lib/models.ts` | Download, SHA-256 check, update and removal of model pairs (F17–F20). The manifest is bundled, so nothing goes online until a click. |
| `src/content/` | Button next to the selection and the translation window, in a closed Shadow DOM (F11, A4). |
| `src/options/`, `src/onboarding/` | Settings (Languages, Selected text, About) and first run, after the mockups. |
| `scripts/check-network.mjs` | P1: the package may name only the allowed addresses. |
| `e2e/` | Playwright with the extension loaded; models come from a local server (`npm run models` fetches them into `.models`). |

```
npm run check      # types, unit tests, build + P1, end-to-end tests
```

## Stage 1: engine and model mirror

| Path | What |
|---|---|
| `engine/` | Pinned engine: `bergamot-translator.wasm` (v0.6.0, WASM 3.0) and its JS glue, with `lock.json` (sizes, SHA-256, sources). |
| `models/lock.json` | Pinned Mozilla models: he→en 1.0, en→ru 2.0 (shipped since 07.12, as Firefox on computers) and en→ru 2.1 (the lighter build Firefox gives Android, kept for comparison). |
| `scripts/mirror.py` | One command: checks the engine, downloads and verifies every model file, copies the engine source with all submodules, builds `manifest.json`, `NOTICE`, `SHA256SUMS` into `dist/release`. |
| `scripts/publish.sh` | Uploads `dist/release` as a GitHub release and verifies each asset by downloading it back. |
| `bench/run.py` | Speed and quality (chrF++) of the engine in a real browser; results go outside the repo. |
| `NOTICE` | License texts of everything compiled into the engine (generated by `mirror.py`). |

```
python3 scripts/mirror.py --repo OWNER/NAME --tag mirror-v1
scripts/publish.sh OWNER/NAME mirror-v1
python3 bench/run.py phrases.json --out ~/bench-results --browser chrome   # macOS, installed Chrome
```

## Licenses

Own code: MPL-2.0 (`LICENSE`). Engine: MPL-2.0, source in the release (`engine-src-*.tar.gz`,
`SOURCES.txt`). Models: Mozilla, MPL-2.0. Libraries inside the engine: MIT, Apache-2.0, BSD,
see `NOTICE`.
