# Ответы для вкладки «Privacy practices»

Вставлять в поля как есть (по-английски: их читает проверяющий в Google).

## Single purpose

```
Tirgum translates web page text and selected text from Hebrew and English into Russian, entirely on the user's computer, with an offline translation engine and downloaded language models.
```

## Permission justification

**storage**
```
Saves the extension's settings and the translation mode the user chose for a site.
```

**unlimitedStorage**
```
The offline language models are about 69 MB; they are kept in the extension's IndexedDB so that translation works without a network.
```

**offscreen**
```
The translation engine (WebAssembly) runs in a Web Worker of an offscreen document, because a service worker cannot keep the models loaded or start workers.
```

**contextMenus**
```
Adds the context menu item «Перевести выделенное на русский» (Translate selection to Russian).
```

**activeTab**
```
When the user clicks the toolbar icon, presses the shortcut or uses the context menu, the extension translates the current tab only.
```

**scripting**
```
Injects the page translation script into the active tab when the user asks for a translation, and registers the optional selection button script when the user turns it on.
```

**Host permission (optional_host_permissions: <all_urls>)**
```
Optional, requested only when the user turns on the button shown next to selected text on any site. It is used to show that button; no page content is sent anywhere.
```

## Remote code

**Are you using remote code?** No.

```
All JavaScript and the WebAssembly translation engine are included in the package. The extension downloads only data files: the language models (neural network weights, vocabulary and lexicon) from GitHub releases. They are never executed as code.
```

## Data usage

Не отмечать ни одного типа данных (Personally identifiable information, Health, Financial, Authentication, Personal communications, Location, Web history, User activity, Website content: ничего не собираем и не передаём).

Отметить все три подтверждения:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

## Privacy policy URL

Адрес опубликованной `privacy-policy.md`, например
`https://github.com/igor-markin/tirgum/blob/main/store/privacy-policy.md` (после того как репозиторий станет публичным).
