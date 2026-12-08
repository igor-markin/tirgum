// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// F23: first run in three steps: download the languages, turn on the selection button (P5) or
// «Не сейчас» (Not now), a hint how to translate.

import { watchModels } from '../ui/page';
import { h, icon } from '../ui/dom';
import { mb } from '../lib/format';
import { send } from '../lib/messages';
import type { ModelsState } from '../lib/models';
import { getSettings, setSettings } from '../lib/config';
import { hasAllSites, requestAllSites, requestModelAccess } from '../lib/access';

const s1 = document.getElementById('s1-acts')!;
const s1Text = document.getElementById('s1-text')!;
const s2 = document.getElementById('s2-acts')!;
let models: ModelsState | null = null;
let note = '';

async function download(): Promise<void> {
  if (!(await requestModelAccess())) {
    note = 'Без доступа к GitHub языки не скачать. Нажмите кнопку ещё раз и разрешите доступ.';
    return drawStep1();
  }
  note = '';
  models = await send<ModelsState>({ type: 'models:download', pairs: models!.pairs.filter((p) => !p.variant && !p.installedVersion).map((p) => p.pair) });
  drawStep1();
}

function drawStep1(): void {
  if (!models) return;
  const ps = models.pairs.filter((p) => !p.variant); // the big Hebrew model is optional, in Settings → Languages
  const total = ps.reduce((s, p) => s + (p.available?.size ?? 0), 0);
  s1Text.textContent = `Иврит → русский: 2 набора, ${mb(total)}. Английский → русский входит в них.`;
  const live = ps.filter((p) => p.progress);
  const failed = ps.find((p) => p.status === 'error');
  if (ps.every((p) => p.installedVersion && !p.progress)) {
    s1.replaceChildren(h('span', { class: 'state', role: 'status' }, icon('check'), 'Языки скачаны и проверены'));
  } else if (live.length) {
    const done = live.reduce((s, p) => s + p.progress!.done, 0) + ps.filter((p) => p.installedVersion && !p.progress).reduce((s, p) => s + (p.available?.size ?? 0), 0);
    const pct = total ? Math.round((done / total) * 100) : 0;
    s1.replaceChildren(
      h('span', { class: 'state', role: 'status' }, `Скачивается: ${mb(done).replace(' МБ', '')} из ${mb(total)}`),
      h('button', { type: 'button', class: 'key', onclick: () => live.forEach((p) => void send({ type: 'models:cancel', pair: p.pair })) }, 'Отменить'),
      h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Загрузка языков', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), style: 'flex-basis:100%' }, h('i', { style: `width:${pct}%` })),
    );
  } else {
    const label = failed ? 'Повторить' : `Скачать ${mb(ps.filter((p) => !p.installedVersion).reduce((s, p) => s + (p.available?.size ?? 0), 0))}`;
    const why = failed?.error?.kind === 'checksum'
      ? 'Файл повреждён: контрольная сумма не совпала, файл удалён.'
      : failed ? 'Не удалось связаться с GitHub. Скачивание продолжится с того же места.' : note;
    s1.replaceChildren(
      h('button', { type: 'button', class: 'key key--primary', onclick: () => void download() }, label),
      why ? h('span', { class: 'state', role: 'alert' }, icon('alert'), why) : '',
    );
  }
}

async function drawStep2(choice?: 'on' | 'later'): Promise<void> {
  const on = (await getSettings()).selectionButton && (await hasAllSites());
  if (on) {
    s2.replaceChildren(h('span', { class: 'state', role: 'status' }, icon('check'), 'Кнопка включена'));
  } else if (choice === 'later') {
    s2.replaceChildren(h('span', { class: 'state', role: 'status' }, 'Выключена. Включить можно в настройках, раздел «Выделенный текст».'));
  } else {
    s2.replaceChildren(
      h('button', { type: 'button', class: 'key', onclick: async () => {
        const ok = await requestAllSites();
        await setSettings({ selectionButton: ok });
        void drawStep2(ok ? 'on' : 'later');
      } }, 'Включить'),
      h('button', { type: 'button', class: 'key', onclick: () => void drawStep2('later') }, 'Не сейчас'),
    );
  }
}

watchModels((s) => { models = s; drawStep1(); });
void drawStep2();
