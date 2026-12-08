// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/.

// Page translation, part 2 (F5, F7): puts the engine's HTML back into the page. Every tag in the
// translation carries the id of the page element it came from. In place (mode "replace") the
// page's own elements are reused, so links, their listeners and the page scripts' references to
// them keep working; only text nodes are new. Everything changed is recorded, so the original
// comes back exactly (Restore).

/** What was in the page before: element → its children then. */
export type Journal = Map<Element, Node[]>;

export function remember(journal: Journal, el: Element): void {
  if (!journal.has(el)) journal.set(el, Array.from(el.childNodes));
}

/**
 * Build the nodes of a translation. With reuse, the first use of each referenced element is the
 * element itself with new children; a second use (the engine can split one tag in two) is a
 * shallow copy. Without reuse (the bilingual copy) every element is a copy. Placeholders for
 * opaque elements (images, code, line breaks) are the element itself, untouched, or a deep copy.
 * Opaque elements the engine dropped are added at the end, so no image or code is lost.
 */
export function buildNodes(html: string, refs: Element[], reuse: boolean, journal: Journal, doc: Document = document): Node[] {
  const tpl = doc.createElement('template');
  tpl.innerHTML = html;
  oneLinkPiece(tpl.content, refs);
  const used = new Set<number>();
  const convert = (src: Node): Node[] => {
    if (src.nodeType === 3) return [doc.createTextNode(src.nodeValue ?? '')];
    if (src.nodeType !== 1) return [];
    const s = src as Element;
    const id = Number(s.getAttribute('data-t'));
    const orig = Number.isInteger(id) && s.hasAttribute('data-t') ? refs[id] : undefined;
    const kids = () => Array.from(s.childNodes).flatMap(convert);
    if (!orig) return kids(); // a tag the engine made up: keep only its text
    const opaque = s.tagName === 'SPAN' && orig.tagName !== 'SPAN' || orig.tagName === 'BR';
    const first = !used.has(id);
    used.add(id);
    if (opaque) {
      if (!first) return [];
      return [reuse ? orig : orig.cloneNode(true)];
    }
    let el: Element;
    if (reuse && first) {
      remember(journal, orig);
      el = orig;
      el.replaceChildren();
    } else {
      el = orig.cloneNode(false) as Element;
    }
    el.append(...kids());
    return [el];
  };
  const out = Array.from(tpl.content.childNodes).flatMap(convert);
  refs.forEach((r, i) => {
    if (used.has(i)) return;
    const tag = r.tagName.toUpperCase();
    // only things without text are kept; dropped text elements had their words merged elsewhere
    if (tag === 'IMG' || tag === 'CODE' || tag === 'SVG' || tag === 'PICTURE' || tag === 'INPUT' || tag === 'BUTTON' || tag === 'SELECT') {
      out.push(reuse ? r : r.cloneNode(true));
    }
  });
  return out;
}

/**
 * A link the engine split over many words («Вы можете» … «свой» … «статус», ps.btl.gov.il, 08.12)
 * stays a link on its longest piece only; the other pieces become plain text. One link a reader
 * sees is better than several links over random words.
 */
function oneLinkPiece(root: DocumentFragment, refs: Element[]): void {
  const pieces = new Map<string, Element[]>();
  for (const el of Array.from(root.querySelectorAll('a[data-t]'))) {
    const id = el.getAttribute('data-t')!;
    if (refs[Number(id)]?.tagName.toUpperCase() !== 'A') continue;
    pieces.set(id, [...(pieces.get(id) ?? []), el]);
  }
  for (const list of pieces.values()) {
    if (list.length < 2) continue;
    const longest = list.reduce((a, b) => ((b.textContent ?? '').trim().length > (a.textContent ?? '').trim().length ? b : a));
    for (const el of list) if (el !== longest) el.replaceWith(...Array.from(el.childNodes));
  }
}

/**
 * Put translated nodes where the unit's nodes were (mode "replace"). The caller remembers the
 * parent before buildNodes, which may move the parent's own children.
 */
export function replaceRun(parent: Element, nodes: Node[], translated: Node[], after: Node | null): void {
  for (const n of nodes) if (n.parentNode === parent) parent.removeChild(n);
  // the run's own elements may be inside the translation (reused): insert after removing them
  const anchor = after && after.parentNode === parent ? after : null;
  for (const t of translated) parent.insertBefore(t, anchor);
}

/** Where a run ends: the node after it, taken before the translation moves anything. */
export const runEnd = (nodes: Node[]): Node | null => nodes[nodes.length - 1]?.nextSibling ?? null;

/** Bring back what the journal recorded, innermost first, and forget it. */
export function restore(journal: Journal): void {
  const entries = Array.from(journal.entries()).reverse();
  for (const [el, kids] of entries) el.replaceChildren(...kids);
  journal.clear();
}
