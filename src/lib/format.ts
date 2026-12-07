// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

/** Megabytes the Russian way (the interface is Russian): 22,6 МБ (decimal megabytes, as in the mockups). */
export function mb(bytes: number): string {
  return (bytes / 1e6).toFixed(1).replace('.', ',') + ' МБ';
}

/** Name of a model pair for people: «Иврит → английский» (Hebrew → English). */
export function pairTitle(from: string, to: string): string {
  const names: Record<string, string> = { he: 'Иврит', en: 'Английский', ru: 'Русский' };
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  return `${names[from] ?? from} → ${lower(names[to] ?? to)}`;
}
