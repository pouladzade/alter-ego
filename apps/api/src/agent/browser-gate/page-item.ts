import { normalize } from './action-words';
import type { PageNode } from './page-snapshot';
import { ancestors, descendants, fullText } from './page-snapshot';

/*
 * Finds out which person, post or product a button belongs to, from the page
 * itself. What the model says about it is never used.
 */

interface Found {
  id: string;
  words: string;
}

/** `/in/jane-doe/overlay/x` with the mark `/in/` is `/in/jane-doe`; without a mark, the path. */
export function itemOfAddress(
  address: string,
  base: string | null,
  mark: string | null,
): string | null {
  let path: string;
  try {
    const url = new URL(address, base ?? undefined);
    if (!/^https?:$/.test(url.protocol)) return null;
    path = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  path = path.toLowerCase().replace(/\/+$/, '');
  if (mark === null) {
    return path === '' ? null : path;
  }
  const at = path.indexOf(mark.toLowerCase());
  const name = at < 0 ? '' : (path.slice(at + mark.length).split('/')[0] ?? '');
  return name === '' ? null : `${mark.toLowerCase()}${name}`;
}

function linksIn(area: PageNode, base: string | null, mark: string | null): Found[] {
  const here = itemOfAddress(base ?? '', null, null);
  return [area, ...descendants(area)].flatMap((node) => {
    const id = node.url === null ? null : itemOfAddress(node.url, base, mark);
    // Without a mark, a link back to the page itself names nothing.
    if (id === null || (mark === null && (id === here || node.url?.startsWith('#')))) return [];
    return [{ id, words: normalize(node.name || fullText(node)) }];
  });
}

/**
 * The item a button acts on: the link in the same card, or the open page. When
 * several items are close, the one named on the button counts; otherwise null.
 */
export function itemOfButton(
  button: PageNode,
  address: string | null,
  mark: string | null,
): string | null {
  const label = normalize(`${button.name} ${fullText(button)}`);
  const page = address === null ? null : itemOfAddress(address, null, mark);
  for (const area of [button, ...ancestors(button)]) {
    const links = linksIn(area, address, mark);
    if (links.length === 0) continue;
    const named = new Set(
      links.filter((l) => l.words.length > 1 && label.includes(l.words)).map((l) => l.id),
    );
    if (named.size === 1) return [...named][0] ?? null;
    if (mark === null) return links[0]?.id ?? page;
    if (page !== null) return page;
    const ids = new Set(links.map((l) => l.id));
    return ids.size === 1 ? ([...ids][0] ?? null) : null;
  }
  return page;
}

export function inDialog(node: PageNode): boolean {
  return ancestors(node).some((n) => n.role === 'dialog' || n.role === 'alertdialog');
}
