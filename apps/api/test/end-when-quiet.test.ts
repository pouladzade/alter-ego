import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { endWhenQuiet } from '../src/end-when-quiet';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('endWhenQuiet', () => {
  it('ends at once when nothing is in hand', () => {
    const end = vi.fn();
    endWhenQuiet(() => true, end);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('waits for the work in hand and then ends once', () => {
    let quiet = false;
    const end = vi.fn();
    endWhenQuiet(() => quiet, end);
    vi.advanceTimersByTime(60_000);
    expect(end).not.toHaveBeenCalled();
    quiet = true;
    vi.advanceTimersByTime(10_000);
    expect(end).toHaveBeenCalledTimes(1);
  });
});
