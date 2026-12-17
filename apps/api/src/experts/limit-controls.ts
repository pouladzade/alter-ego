import type { ExpertEffect, LimitControl } from '@alter-ego/shared';

const COUNTED: LimitControl[] = [
  'perDay',
  'perMonth',
  'minSecondsBetween',
  'breakAfter',
  'recipients',
  'sites',
];

/** The controls an effect has on the limits page, besides the mode. Docs/28 section 9. */
export function controlsFor(effect: ExpertEffect | 'outgoing'): LimitControl[] {
  switch (effect) {
    case 'communicate':
    case 'submit':
    case 'publish':
      return COUNTED;
    case 'pay':
      return ['money', 'sites'];
    case 'disclose':
      return ['recipients', 'sites'];
    case 'outgoing':
      return ['perDay', 'perMonth', 'minSecondsBetween', 'breakAfter'];
    case 'observe':
    case 'draft':
    case 'local_write':
    case 'local_exec':
    case 'local_privileged':
    case 'delete':
    case 'commit':
      return [];
  }
}
