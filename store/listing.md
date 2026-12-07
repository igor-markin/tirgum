# Chrome Web Store listing

Fields of the «Store listing» tab. Listing language: English.

## Name and summary

Both come from `src/manifest.json` and cannot be edited in the dashboard. The extension's interface
is Russian, so they are Russian too:

- Name: **Tirgum**
- Summary (at most 132 characters): «Перевод с иврита и английского на русский прямо на компьютере, без облака.»
  (Translation from Hebrew and English into Russian right on your computer, without the cloud.)

## Description

```
Tirgum translates Hebrew and English into Russian right on your computer. Page text is never sent anywhere: not to the cloud, not to our server, not to Google.

What it does:
• Translates a whole page: the Tirgum icon on the toolbar → «Перевести страницу» (Translate page), or Alt+Shift+T. Hover over a paragraph to see the original.
• Shows both languages: the translation appears under each paragraph and the original stays in place.
• Translates selected text: the button next to the selection, or right-click → «Перевести выделенное на русский» (Translate selection to Russian).
• Brings the original back with one click.

Made for Israeli websites: government services, health funds, banks, municipalities. Terms such as teudat zehut, Bituah Leumi or the personal account are translated with a built-in glossary, and a menu that grows longer in Russian is made to fit instead of running under the buttons next to it.

The extension's interface is in Russian.

How it works:
On first run Tirgum downloads the language models (about 69 MB) from GitHub. After that it translates without the internet. The models are Mozilla's open models (the Firefox Translations project) and the engine is bergamot-translator. Hebrew is translated into Russian through English.

Privacy:
Tirgum collects no data, has no analytics and shows no ads. Its only network requests download the models from GitHub when you click «Скачать» (Download).

Licence: MPL-2.0. Source code: https://github.com/igor-markin/tirgum
```

## Category

Tools. Alternative: Productivity.

## Images

- Icon 128×128: `src/icons/icon-128.png` (the same as in the ZIP): 96 px artwork with 16 px of
  transparent space around it, as the store's image guidelines ask.
- Screenshots 1280×800, in this order:
  1. `screenshots/1-page.png`: a page in Russian, the original on hover.
  2. `screenshots/2-bilingual.png`: both languages, the translation under each block.
  3. `screenshots/3-selection.png`: translation of selected text.
  4. `screenshots/4-first-run.png`: first run, downloading the languages.
- Small promo tile 440×280: `promo-440x280.png` (PNG without transparency).
- The marquee promo tile 1400×560 is optional and not made.

The icon and the promo tile are drawn by `node scripts/icons.mjs` from `src/icons/icon.svg`.

The page in the screenshots is made up (`e2e/pages/store-demo.html`): no real site or logo. To take
them again: `node scripts/build.mjs --test && node scripts/store-shots.mjs` (needs the models in
`.models`, `npm run models`).

## Links

- Homepage URL: https://github.com/igor-markin/tirgum
- Support URL: https://github.com/igor-markin/tirgum/issues
- Privacy policy: see `privacy-policy.md`.
