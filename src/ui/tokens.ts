// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Cobalt theme from the mockups (Hallmark): one blue only for the main action, choice and state.
// Colour never carries meaning alone: every state is also a word.
export const TOKENS = `--accent:oklch(52% 0.19 258);--accent-strong:oklch(43% 0.2 262);--accent-edge:oklch(39% 0.16 260);--accent-soft:oklch(95% 0.028 256);--selection:oklch(81% 0.045 255);--ink:oklch(21% 0.028 262);--ink-2:oklch(36% 0.022 260);--muted:oklch(50% 0.018 258);--line:oklch(83% 0.012 252);--line-soft:oklch(90% 0.009 252);--panel:oklch(96.2% 0.008 252);--surface:oklch(98.6% 0.005 250);--key-face:oklch(99.4% 0.003 250);--on-accent:oklch(98.6% 0.005 250);--shadow-pop:0 10px 30px oklch(21% 0.028 262 / 0.16);--shadow-tip:0 6px 20px oklch(21% 0.028 262 / 0.22);--shadow-key:0 3px 0 0 oklch(80% 0.016 254),0 6px 8px -4px oklch(21% 0.028 262 / 0.28),inset 0 1px 0 oklch(100% 0 0 / 0.9);--shadow-key-accent:0 3px 0 0 oklch(39% 0.16 260),0 6px 8px -4px oklch(30% 0.12 260 / 0.45),inset 0 1px 0 oklch(100% 0 0 / 0.22);--shadow-key-press:inset 0 1px 2px oklch(21% 0.028 262 / 0.14);--font:"Tirgum Plex","IBM Plex Sans",system-ui,sans-serif;--font-he:"Tirgum Plex Hebrew","IBM Plex Sans Hebrew","Tirgum Plex",system-ui,sans-serif;--fs-xs:12px;--fs-s:14px;--fs-m:17px;--fs-l:20px;--fs-xl:24px`;

export const KEYS = `
.key{border:1px solid var(--line);border-radius:6px;background:var(--key-face);color:var(--ink);box-shadow:var(--shadow-key);cursor:pointer;white-space:nowrap;flex-shrink:0;font:inherit;transition:transform 120ms ease-out,box-shadow 120ms ease-out}
.key:hover{transform:translateY(-1px)}.key:active{transform:translateY(3px);box-shadow:var(--shadow-key-press)}
.key--primary{background:var(--accent);border-color:var(--accent-edge);color:var(--on-accent);box-shadow:var(--shadow-key-accent)}
.key:disabled{opacity:.55;cursor:not-allowed;transform:none}
:is(a,button,input,label):focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.cut{border-radius:8px}
@supports (corner-shape: bevel){.cut{border-radius:16px 4px 16px 4px;corner-shape:bevel round bevel round}}
@media (prefers-reduced-motion: reduce){.key{transition:none}.key:hover,.key:active{transform:none}}
`;
