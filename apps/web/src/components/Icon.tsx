import type { JSX } from 'react';

/**
 * The Cortex icon sprite lives in `public/icons.svg` (a copy of
 * `design/cortex/icons.svg`). Icons render through `<use href="/icons.svg#id">`
 * so they inherit `currentColor` and theme with the page. The ids below are the
 * complete typed union of the symbols in the sprite.
 */
export const ICON_IDS = [
  'autopilot',
  'play',
  'stop',
  'pause',
  'queue',
  'done',
  'failed',
  'cancelled',
  'running',
  'apply',
  'search',
  'mail-send',
  'mail-read',
  'job',
  'chat',
  'memory',
  'document',
  'case',
  'approval',
  'grant',
  'activity',
  'settings',
  'profile',
  'limit',
  'clock',
  'break',
  'warning',
  'captcha',
  'link',
  'copy',
  'retry',
  'close',
  'expand',
  'collapse',
  'filter',
  'upload',
  'download',
  'lock',
  'shield',
  'cost',
  'error',
  'info',
  'success',
  'menu',
  'add',
  'edit',
  'send',
  'tool',
  'result',
  'history',
  'mic',
  'sound-on',
  'sound-off',
  'sidebar',
] as const;

export type IconName = (typeof ICON_IDS)[number];

export const ICON_SIZES = { sm: 16, md: 20, lg: 24 } as const;

export type IconSize = keyof typeof ICON_SIZES;

interface IconProps {
  name: IconName;
  size?: IconSize;
  /** Accessible name; without it the icon is hidden from assistive tech. */
  label?: string;
}

/**
 * One icon from the sprite. Decorative by default (`aria-hidden`); pass a
 * `label` when the icon carries meaning that no adjacent text provides.
 */
export function Icon({ name, size = 'md', label }: IconProps): JSX.Element {
  return (
    <svg
      className={`icon icon-${size}`}
      width={ICON_SIZES[size]}
      height={ICON_SIZES[size]}
      viewBox="0 0 24 24"
      aria-hidden={label === undefined ? true : undefined}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
    >
      <use href={`/icons.svg#${name}`} />
    </svg>
  );
}
