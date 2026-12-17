/*
 * Between the pages and the window of alter-ego on the desktop (apps/desktop). In an ordinary
 * browser there is no such window, and the pages work without it.
 */

/** What the icon near the clock shows; the page is the one that knows it. */
export interface DesktopState {
  look: 'quiet' | 'busy' | 'needs' | 'problem' | 'off';
  /** The state in words, for the menu of the icon. */
  label: string;
  /** An expert works and can be stopped. */
  canStop: boolean;
  /** It listens or speaks; the window must not be replaced now. */
  voice: boolean;
}

/** `talk`: the owner pressed the key to talk. `stop`: stop the work, like Stop in the header. */
export type DesktopCommand = 'talk' | 'stop';

export interface DesktopBridge {
  report(state: DesktopState): void;
  /** Returns a function that ends it. A press of the key before the page was ready is not lost. */
  on(command: DesktopCommand, run: () => void): () => void;
  /** Hides the small window for talking. */
  closeTalk(): void;
  /** Starts the app when it does not run. */
  startEngine(): void;
}

/** The small window for talking shows this page. */
export const TALK_HASH = '#/talk';
