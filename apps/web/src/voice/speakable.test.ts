import { describe, expect, it } from 'vitest';
import { speakable } from './speakable';

describe('speakable', () => {
  it('leaves out signs, addresses and tables', () => {
    expect(
      speakable(
        '## Report\n\n**Sent 3 of 10**, all *pending*.\n\n| Name | Role |\n|---|---|\n| Ada | Manager |\n\n- See [the list](https://www.example.org/a_b)\n- Done `now`',
      ),
    ).toBe('Report. Sent 3 of 10, all pending. See the list. Done now.');
  });

  it('leaves out pictures', () => {
    expect(speakable('Sent ✅ 3 of 10 🎉')).toBe('Sent 3 of 10.');
  });

  it('keeps ordinary words as they are', () => {
    expect(speakable('It is 3 * 4 = 12, and snake_case stays.')).toBe(
      'It is 3 * 4 = 12, and snake_case stays.',
    );
    expect(speakable('| only | a table |')).toBe('');
  });
});
