import type { DesktopState } from '@alter-ego/shared';

/** The engine as the window sees it. */
export type Engine = 'unknown' | 'up' | 'down';

export const NOT_RUNNING: DesktopState = {
  look: 'off',
  label: 'Not running',
  canStop: false,
  voice: false,
};
const CONNECTING: DesktopState = { ...NOT_RUNNING, label: 'Connecting' };

/** What the icon near the clock shows. Without the engine, the last report of the page is old. */
export function shown(engine: Engine, page: DesktopState | null): DesktopState {
  if (engine === 'down') return NOT_RUNNING;
  if (engine === 'unknown' || page === null) return CONNECTING;
  return page;
}

/** A new version was installed beside this one, and nobody would notice the window change. */
export function canReplace(
  versions: { own: string; current: string | null },
  now: { engine: Engine; inUse: boolean; state: DesktopState },
): boolean {
  const isNew = versions.current !== null && versions.current !== versions.own;
  return isNew && now.engine === 'up' && !now.inUse && !now.state.voice;
}

/** Only the app itself may open in the window; everything else belongs in the browser. */
export function isOwnPage(url: string, engine: URL): boolean {
  try {
    return new URL(url).origin === engine.origin;
  } catch {
    return false;
  }
}

/** A link that may be handed to the browser: never a file or a program. */
export function isWebLink(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/** The address of the engine; only on this computer, because the window trusts it. */
export function engineAddress(given: string | undefined): URL {
  const url = new URL(given ?? 'http://127.0.0.1:3000/');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    throw new Error('the window only shows the app on this computer');
  }
  return url;
}
