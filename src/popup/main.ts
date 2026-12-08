// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// The extension window (F1, F5, F6, F10), after the mockup: which site and language, the main
// button, how far the translation got, how the translation shows.

import '../ui/page';
import './popup.css';
import { h, icon } from '../ui/dom';
import { send, type PageCommand, type PageStatus } from '../lib/messages';
import { getSettings, setSettings } from '../lib/config';
import { hasAllSites, requestAllSites } from '../lib/access';
import { HE_PAIR, type HeModel } from '../lib/lang';
import type { ModelsState } from '../lib/models';

const main = document.getElementById('main')!;
const GEAR = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
const LOCK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const ARROW = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

const NAMES = { he: 'Иврит', en: 'Английский' } as const;
const MODE_HINT = {
  replace: 'Текст заменяется переводом. Оригинал видно, если задержать на нём курсор.',
  bilingual: 'Перевод показывается под каждым абзацем оригинала.',
} as const;

let tabId = 0;
let host = '';
let status: PageStatus = { state: 'idle', source: null, mode: 'replace', done: 0, sent: 0, total: 0 };
let noPage = false; // a page Chrome does not let extensions touch
let timer = 0;
/** Hebrew → English model now, and whether the big one is downloaded (the switch shows only then) */
let heModel: HeModel = 'tiny';
let bigReady = false;
/** Igor 08.12: Hebrew pages translate themselves (needs access to all sites) */
let autoHebrew = false;

const gear = document.getElementById('settings')!;
gear.innerHTML = GEAR;
gear.addEventListener('click', () => void chrome.runtime.sendMessage({ type: 'open-options' }));
document.querySelector('.lock')!.prepend(frag(LOCK));

function frag(svg: string): Node {
  const t = document.createElement('template');
  t.innerHTML = svg;
  return t.content.firstChild!;
}

async function cmd(c: PageCommand): Promise<void> {
  const r = await chrome.tabs.sendMessage(tabId, c).catch(() => null) as PageStatus | null;
  if (r) status = r;
  draw();
}

function key(label: string, onclick: () => void, primary: boolean, cls = 'wide'): HTMLButtonElement {
  return h('button', { type: 'button', class: `key ${cls}` + (primary ? ' key--primary' : ''), onclick }, label);
}

function draw(): void {
  clearTimeout(timer);
  const nodes: Node[] = [];

  const pair = status.source
    ? [h('span', {}, NAMES[status.source]), frag(ARROW), h('span', {}, 'Русский')]
    : [h('span', {}, 'Язык не определён')];
  nodes.push(h('div', { class: 'site' },
    h('div', { class: 'host' }, host || 'эта страница'),
    h('div', { class: 'pair' }, ...pair),
    h('div', { class: 'how' }, status.source ? 'Язык определён по тексту страницы' : ' '),
  ));

  if (noPage) {
    nodes.push(h('div', { class: 'hint' }, 'На этой странице Chrome не разрешает расширениям работать. Откройте обычный сайт.'), autoBox());
    main.replaceChildren(...nodes);
    return;
  }

  switch (status.state) {
    case 'idle':
      nodes.push(key('Перевести страницу', () => void cmd({ type: 'page:start' }), true));
      break;
    case 'translating': {
      const pct = status.total ? Math.round((status.done / status.total) * 100) : 0;
      nodes.push(h('div', { class: 'box' },
        h('div', { class: 'line' }, h('b', {}, 'Перевожу…'), h('span', {}, `${status.done} из ${status.total} блоков`)),
        h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' },
          h('i', { style: `width:${pct}%` })),
        key('Остановить', () => void cmd({ type: 'page:stop' }), false, ''),
      ));
      timer = setTimeout(() => void cmd({ type: 'page:status' }), 400) as unknown as number;
      break;
    }
    case 'done':
      nodes.push(h('div', { class: 'ok' }, icon('check'),
        h('span', {}, h('b', {}, 'Страница переведена. '), 'Новые блоки переводятся сами.')));
      nodes.push(key('Показать оригинал', () => void cmd({ type: 'page:restore' }), false));
      break;
    case 'stopped':
      nodes.push(h('div', { class: 'ok' }, icon('info'),
        h('span', {}, `Остановлено: переведено ${status.done} из ${status.total} блоков.`)));
      nodes.push(key('Продолжить перевод', () => void cmd({ type: 'page:start' }), true));
      nodes.push(key('Показать оригинал', () => void cmd({ type: 'page:restore' }), false));
      break;
    case 'russian':
      nodes.push(h('div', { class: 'ok' }, icon('info'), h('span', {}, 'Страница уже на русском.')));
      break;
    case 'unsupported':
      nodes.push(h('div', { class: 'ok' }, icon('info'),
        h('span', {}, 'Этот язык пока не поддерживается: переводим с иврита и английского.')));
      break;
    case 'no-models':
      nodes.push(h('div', { class: 'ok' }, icon('alert'), h('span', {}, 'Языки ещё не скачаны.')));
      nodes.push(key('Скачать языки', () => void chrome.runtime.sendMessage({ type: 'open-options', tab: 'languages' }), true));
      break;
    case 'error':
      nodes.push(h('div', { class: 'ok' }, icon('alert'),
        h('span', {}, 'Не удалось перевести' + (status.detail ? ': ' + status.detail : '.'))));
      nodes.push(key('Попробовать снова', () => void cmd({ type: 'page:start' }), true));
      break;
  }

  if (status.state !== 'russian' && status.state !== 'unsupported') {
    const seg = (mode: PageStatus['mode'], label: string) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(status.mode === mode),
      onclick: () => void cmd({ type: 'page:mode', mode }),
    }, ...(status.mode === mode ? [icon('check')] : []), label);
    nodes.push(h('div', { class: 'group' },
      h('div', { class: 'label' }, 'Как показывать перевод'),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Режим показа' },
        seg('replace', 'Замена'), seg('bilingual', 'Двуязычно')),
      h('div', { class: 'hint' }, MODE_HINT[status.mode]),
    ));
  }

  if (status.source === 'he' && bigReady) {
    const seg = (m: HeModel, label: string) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(heModel === m),
      onclick: () => void switchModel(m),
    }, ...(heModel === m ? [icon('check')] : []), label);
    nodes.push(h('div', { class: 'group' },
      h('div', { class: 'label' }, 'Модель для иврита'),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Модель для иврита' },
        seg('tiny', 'Быстрая'), seg('big', 'Точная')),
      h('div', { class: 'hint' }, heModel === 'big'
        ? 'OPUS-MT big: точнее понимает смысл, переводит медленнее.'
        : 'Mozilla, как в Firefox: быстрее, иногда путает смысл.'),
    ));
  }

  nodes.push(autoBox());
  main.replaceChildren(...nodes);
}

/** Igor 08.12: the auto translation switch, also in Settings → Автоперевод. */
function autoBox(): HTMLElement {
  const input = h('input', { type: 'checkbox', id: 'auto-he', checked: autoHebrew });
  input.addEventListener('change', () => {
    if (input.checked) {
      // Chrome's prompt may close this window: the setting is saved first, and taken back on «no»
      const asked = requestAllSites();
      autoHebrew = true;
      void setSettings({ autoHebrew: true });
      void asked.then(async (ok) => {
        if (!ok) { autoHebrew = false; await setSettings({ autoHebrew: false }); return draw(); }
        if (status.source === 'he' && status.state === 'idle') await cmd({ type: 'page:start' });
        else draw();
      });
    } else {
      autoHebrew = false;
      void setSettings({ autoHebrew: false });
      draw();
    }
  });
  return h('label', { class: 'auto', for: 'auto-he' }, input, h('span', {}, 'Переводить иврит автоматически'));
}

/** Igor 08.12: compare the two models on the same page, so a translated page is translated again. */
async function switchModel(m: HeModel): Promise<void> {
  if (m === heModel) return;
  heModel = m;
  await setSettings({ heModel: m });
  if (status.state === 'done' || status.state === 'stopped' || status.state === 'translating') {
    await cmd({ type: 'page:restore' });
    await cmd({ type: 'page:start' });
  } else draw();
}

async function init(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab?.id ?? 0;
  try {
    host = tab?.url ? new URL(tab.url).hostname : '';
  } catch { host = ''; }
  const cmds = await chrome.commands.getAll();
  document.getElementById('shortcut')!.textContent = cmds.find((c) => c.name === 'translate-page')?.shortcut || '';
  const [settings, models] = await Promise.all([getSettings(), send<ModelsState>({ type: 'models:get' }).catch(() => null)]);
  bigReady = !!models?.pairs.find((p) => p.pair === HE_PAIR.big)?.installedVersion;
  heModel = settings.heModel === 'big' && bigReady ? 'big' : 'tiny';
  autoHebrew = settings.autoHebrew && (await hasAllSites());
  if (!tabId) { noPage = true; return draw(); }
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['page.js'] });
  } catch {
    noPage = true;
    return draw();
  }
  await cmd({ type: 'page:status' });
}

void init();
