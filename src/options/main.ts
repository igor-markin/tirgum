// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Settings page (the interface is Russian): Languages (F17–F20), Selected text (F13, P5), About
// (L-rows of the spec).

import { watchModels } from '../ui/page';
import { h, icon } from '../ui/dom';
import { mb, pairTitle } from '../lib/format';
import { send } from '../lib/messages';
import type { ModelsState, PairState } from '../lib/models';
import { getSettings, setSettings, DEFAULT_SETTINGS, type Settings } from '../lib/config';
import { HE_PAIR, type HeModel } from '../lib/lang';
import { ALL_SITES, hasAllSites, requestAllSites, requestModelAccess } from '../lib/access';

const main = document.getElementById('main')!;
let models: ModelsState | null = null;
let accessDenied = false;
let currentSettings: Settings = DEFAULT_SETTINGS;

const TABS: Record<string, { title: string; render: () => Promise<Node[]> | Node[] }> = {
  languages: { title: 'Языки', render: renderLanguages },
  selection: { title: 'Выделенный текст', render: renderSelection },
  about: { title: 'О программе', render: renderAbout },
};

function tab(): string {
  const t = location.hash.slice(1);
  return t in TABS ? t : 'languages';
}

let drawing = 0;
async function draw(): Promise<void> {
  const id = ++drawing;
  currentSettings = await getSettings();
  const t = tab();
  for (const a of document.querySelectorAll('nav.side a')) {
    if (a.getAttribute('href') === '#' + t) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.title = `Tirgum: ${TABS[t].title.toLowerCase()}`;
  const nodes = await TABS[t].render();
  if (id !== drawing) return; // a newer draw started meanwhile
  // keep keyboard focus on the same button across redraws
  const focused = (document.activeElement as HTMLElement | null)?.dataset?.focus;
  main.replaceChildren(...nodes);
  if (focused) (main.querySelector(`[data-focus="${focused}"]`) as HTMLElement | null)?.focus();
}

// ---------- Languages ----------

/** Ask for GitHub access inside the click, then start the downloads. */
async function download(pairs: string[]): Promise<void> {
  if (!(await requestModelAccess())) {
    accessDenied = true;
    return void draw();
  }
  accessDenied = false;
  models = await send<ModelsState>({ type: 'models:download', pairs });
  void draw();
}

function button(label: string, focus: string, onclick: () => void, primary = false): HTMLButtonElement {
  return h('button', { type: 'button', class: primary ? 'key key--primary' : 'key', 'data-focus': focus, onclick }, label);
}

function pairCard(p: PairState): HTMLElement {
  const title = pairTitle(p.from, p.to);
  const version = p.installedVersion ?? p.available?.version;
  const size = p.available ? mb(p.available.size) : null;
  const meta = [version && `Версия ${version}`, size, `лицензия ${p.license}`].filter(Boolean).join(', ');
  const head = h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'name' }, title), h('div', { class: 'meta' }, meta)));
  const card = h('section', { class: 'card cut', 'data-pair': p.pair, 'aria-label': title }, head);
  const row = head;

  if (p.status === 'downloading' && p.progress) {
    const { done, total } = p.progress;
    row.append(
      h('span', { class: 'state', role: 'status' }, `Скачивается: ${mb(done).replace(' МБ', '')} из ${mb(total)}`),
      button('Отменить', `cancel-${p.pair}`, () => void send({ type: 'models:cancel', pair: p.pair })),
    );
    const pct = total ? Math.round((done / total) * 100) : 0;
    card.append(h('div', { class: 'bar', role: 'progressbar', 'aria-label': `Загрузка: ${title}`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, h('i', { style: `width:${pct}%` })));
  } else if (p.status === 'error' && p.error) {
    const again = p.error.kind === 'checksum' ? 'Скачать снова' : 'Повторить';
    row.append(button(again, `retry-${p.pair}`, () => void download([p.pair]), true));
    card.append(errorText(p));
  } else if (p.installedVersion) {
    row.append(h('span', { class: 'state' }, icon('check'), 'Установлен'));
    if (p.updateAvailable && p.available) {
      row.append(button(`Обновить до ${p.available.version}`, `update-${p.pair}`, () => void download([p.pair]), true));
    }
    row.append(button('Удалить', `remove-${p.pair}`, () => void send({ type: 'models:remove', pair: p.pair })));
  } else {
    row.append(h('span', { class: 'state' }, 'Не скачан'), button('Скачать', `download-${p.pair}`, () => void download([p.pair]), true));
  }
  return card;
}

function errorText(p: PairState): HTMLElement {
  const e = p.error!;
  const title = pairTitle(p.from, p.to);
  const lines: Record<string, [string, string]> = {
    checksum: [`${title}: файл повреждён`, 'Контрольная сумма не совпала, файл удалён. Набор нужно скачать заново.'],
    network: ['Не удалось связаться с GitHub', 'Уже скачанные языки работают. Скачивание продолжится с того же места.'],
    storage: ['Не удалось сохранить файл', 'Возможно, на диске мало места.'],
    cancelled: ['Скачивание отменено', ''],
  };
  const [b, text] = lines[e.kind] ?? lines.network;
  return h('div', { class: 'alert cut', role: 'alert' },
    h('b', {}, icon('alert'), b),
    text && h('span', {}, text),
    h('span', { class: 'meta' }, [e.file && `Файл ${e.file}.`, e.message].filter(Boolean).join(' ')),
  );
}

// ---------- Hebrew → English model (Igor 08.12: Mozilla tiny or OPUS-MT big) ----------

function heModelBlock(state: ModelsState, settings: Settings): Node[] {
  const tiny = state.pairs.find((p) => p.pair === HE_PAIR.tiny);
  const big = state.pairs.find((p) => p.pair === HE_PAIR.big);
  if (!tiny || !big) return [];
  const bigReady = !!big.installedVersion;
  const chosen: HeModel = settings.heModel === 'big' && bigReady ? 'big' : 'tiny';
  const choose = async (m: HeModel) => { await setSettings({ heModel: m }); void draw(); };

  const option = (m: HeModel, name: string, about: string, enabled: boolean) => {
    const id = `he-model-${m}`;
    const input = h('input', { type: 'radio', name: 'he-model', id, value: m, checked: chosen === m, disabled: !enabled, 'data-focus': id });
    input.addEventListener('change', () => void choose(m));
    return h('label', { class: 'choice', for: id }, input,
      h('span', { class: 'grow' }, h('span', { class: 'name' }, name, chosen === m ? ' — выбрана' : ''), h('span', { class: 'meta' }, about)));
  };

  const size = (p: PairState) => (p.available ? mb(p.available.size) : null);
  const bigAbout = [
    `Helsinki-NLP OPUS-MT, лицензия ${big.license}`,
    size(big),
    'точнее понимает смысл, но переводит медленнее',
  ].filter(Boolean).join(', ');

  const card = h('section', { class: 'card cut', 'data-pair': big.pair, 'aria-label': 'Модель для иврита' },
    h('div', { class: 'name' }, 'Модель для иврита'),
    h('span', { class: 'lead' }, 'Какой моделью переводить с иврита на английский, первый шаг перевода на русский.'),
    option('tiny', 'Быстрая (Mozilla)', ['модель Firefox', size(tiny)].filter(Boolean).join(', '), true),
    option('big', 'Точная (OPUS-MT big)', bigAbout, bigReady));

  const row = h('div', { class: 'row' });
  if (!big.available && !bigReady) {
    row.append(h('div', { class: 'grow' }, h('span', { class: 'state' }, icon('info'), 'Точная модель ещё готовится. Она появится здесь после «Проверить обновления».')));
  } else if (big.status === 'downloading' && big.progress) {
    const { done, total } = big.progress;
    row.append(
      h('div', { class: 'grow' }, h('span', { class: 'state', role: 'status' }, `Скачивается: ${mb(done).replace(' МБ', '')} из ${mb(total)}`)),
      button('Отменить', `cancel-${big.pair}`, () => void send({ type: 'models:cancel', pair: big.pair })));
    const pct = total ? Math.round((done / total) * 100) : 0;
    card.append(h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Загрузка точной модели', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, h('i', { style: `width:${pct}%` })));
  } else if (big.status === 'error' && big.error) {
    row.append(button(big.error.kind === 'checksum' ? 'Скачать снова' : 'Повторить', `retry-${big.pair}`, () => void download([big.pair]), true));
    card.append(errorText(big));
  } else if (bigReady) {
    row.append(h('div', { class: 'grow' }, h('span', { class: 'state' }, icon('check'), `Точная модель установлена, версия ${big.installedVersion}`)));
    if (big.updateAvailable && big.available) row.append(button(`Обновить до ${big.available.version}`, `update-${big.pair}`, () => void download([big.pair]), true));
    row.append(button('Удалить', `remove-${big.pair}`, async () => {
      if (settings.heModel === 'big') await setSettings({ heModel: 'tiny' });
      void send({ type: 'models:remove', pair: big.pair });
    }));
  } else {
    row.append(
      h('div', { class: 'grow' }, h('span', { class: 'state' }, 'Точная модель не скачана')),
      button(`Скачать ${size(big)} и включить`, `download-${big.pair}`, async () => {
        await setSettings({ heModel: 'big' }); // takes effect once downloaded; until then the fast model translates
        void download([big.pair]);
      }, true));
  }
  card.append(row);
  return [card,
    h('div', { class: 'note' }, icon('info'), h('span', {}, 'Модель меняется сразу: уже переведённую страницу переведите заново из окна расширения. Переключать модель можно и там.'))];
}

function renderLanguages(): Node[] {
  const settings = currentSettings;
  const title = h('div', { class: 'title' },
    h('h1', {}, 'Языки'),
    h('p', { class: 'lead' }, 'Модели скачиваются только по кнопке и проверяются по SHA-256. После скачивания перевод работает без интернета.'));
  if (!models) return [title, h('p', { class: 'meta' }, 'Загружаю…')];
  const out: Node[] = [title];
  // the main sets; another model for the same languages (big) is in its own block below
  const main = models.pairs.filter((p) => !p.variant);
  const busy = main.some((p) => p.status === 'downloading');
  const none = main.every((p) => !p.installedVersion);
  if (none && !busy && main.every((p) => p.status !== 'error')) {
    const total = main.reduce((s, p) => s + (p.available?.size ?? 0), 0);
    out.push(h('div', { class: 'empty cut' },
      h('b', { class: 'name' }, 'Языки ещё не скачаны'),
      h('span', {}, 'Без них перевод не работает. Для иврита нужны оба набора.'),
      button(`Скачать ${mb(total)}`, 'download-all', () => void download(main.map((p) => p.pair)), true)));
  }
  if (accessDenied) {
    out.push(h('div', { class: 'alert cut', role: 'alert' },
      h('b', {}, icon('alert'), 'Нет доступа к GitHub'),
      h('span', {}, 'Модели лежат в релизах GitHub. Без доступа к github.com их не скачать; Chrome спросит его ещё раз по кнопке «Скачать».')));
  }
  out.push(h('div', { class: 'cards' }, ...main.map(pairCard)));
  out.push(h('div', { class: 'note' }, icon('info'), h('span', {}, 'Иврит переводится через английский, поэтому для иврита нужны оба набора.')));
  out.push(...heModelBlock(models, settings));
  const check = models.manifest === 'loading'
    ? h('span', { class: 'meta', role: 'status' }, 'Проверяю…')
    : models.manifest === 'error'
      ? h('span', { class: 'meta', role: 'status' }, `Не удалось проверить: ${models.manifestError ?? 'нет связи'}.`)
      : h('span', { class: 'meta' }, 'Новая версия ставится только по кнопке «Обновить»; старая удаляется после проверки новой.');
  out.push(h('div', { class: 'foot' },
    button('Проверить обновления', 'refresh', async () => {
      if (!(await requestModelAccess())) { accessDenied = true; return void draw(); }
      models = await send<ModelsState>({ type: 'models:refresh' });
      void draw();
    }),
    check));
  return out;
}

// ---------- Selected text ----------

async function renderSelection(): Promise<Node[]> {
  const settings = await getSettings();
  const access = await hasAllSites();
  const on = settings.selectionButton && access;
  const input = h('input', { type: 'checkbox', id: 'sel-on', checked: on, 'data-focus': 'sel-on' });
  input.addEventListener('change', async () => {
    if (input.checked) {
      const ok = await requestAllSites(); // first await: still inside the click
      await setSettings({ selectionButton: ok });
    } else {
      await setSettings({ selectionButton: false });
      // no access kept for nothing (a test build has it as required: removing it throws)
      await chrome.permissions.remove({ origins: ALL_SITES }).catch(() => {});
    }
    void draw();
  });
  return [
    h('div', { class: 'title' },
      h('h1', {}, 'Выделенный текст'),
      h('p', { class: 'lead' }, 'Выделите текст на иврите или английском, и рядом появится маленькая кнопка перевода.')),
    h('div', { class: 'card cut' },
      h('label', { class: 'switch', for: 'sel-on' }, input, 'Кнопка у выделения', h('span', { class: 'state', id: 'sel-state' }, on ? '— включена' : '— выключена')),
      h('span', { class: 'lead' }, 'Работает на любом сайте, поэтому Chrome спросит доступ ко всем сайтам: без него кнопка на страницу не встаёт. Текст страниц при этом никуда не отправляется, перевод идёт на этом компьютере.'),
      settings.selectionButton && !access && h('div', { class: 'alert cut', role: 'alert' },
        h('b', {}, icon('alert'), 'Кнопка включена, но доступа ко всем сайтам нет'),
        h('span', {}, 'Включите переключатель ещё раз и разрешите доступ в окне Chrome.'))),
    h('div', { class: 'note' }, icon('info'), h('span', {}, 'Без кнопки выделенное тоже можно перевести: правая кнопка мыши → «Перевести выделенное на русский».')),
  ];
}

// ---------- About ----------

function link(href: string, text: string): HTMLAnchorElement {
  return h('a', { href, target: '_blank', rel: 'noreferrer' }, text);
}

function renderAbout(): Node[] {
  const v = chrome.runtime.getManifest().version;
  return [
    h('div', { class: 'title' },
      h('h1', {}, 'О программе'),
      h('p', { class: 'lead' }, 'Перевод с иврита и английского на русский прямо на этом компьютере. Текст страниц никуда не отправляется; интернет нужен только чтобы скачать языки.')),
    h('dl', {},
      h('dt', {}, 'Версия'), h('dd', {}, v),
      h('dt', {}, 'Код расширения'), h('dd', {}, 'MPL-2.0, ', link('https://github.com/igor-markin/tirgum', 'исходники')),
      h('dt', {}, 'Движок перевода'), h('dd', {}, 'bergamot-translator v0.6.0 (MPL-2.0), ', link('https://github.com/mozilla/translations', 'исходники mozilla/translations')),
      h('dt', {}, 'Модели перевода'), h('dd', {}, 'открытые модели, обученные Mozilla (MPL-2.0), ', link('https://github.com/igor-markin/tirgum-models/releases', 'наше зеркало')),
      h('dt', {}, 'Точная модель для иврита'), h('dd', {}, 'OPUS-MT, Language Technology Research Group, University of Helsinki (CC-BY 4.0), изменена для движка Firefox; что изменено — в NOTICE ниже, файлы в ', link('https://github.com/igor-markin/tirgum-models/releases', 'нашем зеркале')),
      h('dt', {}, 'Шрифты'), h('dd', {}, 'IBM Plex Sans и IBM Plex Sans Hebrew (SIL OFL 1.1)'),
      h('dt', {}, 'Лицензии'), h('dd', {}, link(chrome.runtime.getURL('NOTICE.txt'), 'NOTICE: тексты всех лицензий'))),
  ];
}

// ---------- start ----------

addEventListener('hashchange', () => void draw());
watchModels((s) => {
  models = s;
  if (tab() === 'languages') void draw();
});
chrome.storage.onChanged.addListener(() => { if (tab() === 'selection' || tab() === 'languages') void draw(); });
chrome.permissions.onAdded.addListener(() => { if (tab() === 'selection') void draw(); });
chrome.permissions.onRemoved.addListener(() => { if (tab() === 'selection') void draw(); });
void draw();
