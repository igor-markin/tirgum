/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */
(async () => {
  const q = new URLSearchParams(location.search);
  const cfg = await (await fetch('/bench-config.json')).json();
  const send = (body) => fetch('/result', { method: 'POST', body: JSON.stringify(body) })
    .then(() => { document.getElementById('out').textContent = 'done'; document.title = 'DONE'; });
  const w = new Worker('worker.js');
  w.onmessage = (e) => send({ ...e.data, enru: cfg.enru, userAgent: navigator.userAgent,
    cores: navigator.hardwareConcurrency, crossOriginIsolated: self.crossOriginIsolated, when: new Date().toISOString() });
  w.onerror = (e) => send({ ok: false, error: 'worker: ' + e.message });
  w.postMessage({ files: cfg.files, phrases: cfg.phrases });
})();
