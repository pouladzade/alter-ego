import type { DesktopBridge, DesktopState } from '@alter-ego/shared';
import type { CoreMood } from '../components/cortexState';

declare global {
  interface Window {
    alterEgoDesktop?: DesktopBridge;
  }
}

/** The window of alter-ego on the desktop, or undefined in an ordinary browser. */
export const desktop: DesktopBridge | undefined =
  typeof window === 'undefined' ? undefined : window.alterEgoDesktop;

const LOOKS: Readonly<Record<CoreMood, DesktopState['look']>> = {
  ready: 'quiet',
  listening: 'busy',
  thinking: 'busy',
  working: 'busy',
  speaking: 'busy',
  needs: 'needs',
  problem: 'problem',
  offline: 'off',
};

/** What the icon near the clock shows for a state of the core. */
export function lookOf(mood: CoreMood): DesktopState['look'] {
  return LOOKS[mood];
}
