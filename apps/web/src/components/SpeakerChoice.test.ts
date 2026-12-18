import { describe, expect, it } from 'vitest';
import { speedWords } from './SpeakerChoice';

describe('speedWords', () => {
  it('names the speed in words, as the slider reads it out', () => {
    expect(speedWords(1)).toBe("1×, the voice's own pace");
    expect(speedWords(1.25)).toBe('1.25×, faster');
    expect(speedWords(0.75)).toBe('0.75×, slower');
    // A slider step can land on 1.1500000000000001.
    expect(speedWords(1.1500000000000001)).toBe('1.15×, faster');
  });
});
