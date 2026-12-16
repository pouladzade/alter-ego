import { describe, it, expect } from 'vitest';
import { guessLanguage } from './speechLanguage';

describe('guessLanguage', () => {
  it('detects German and English replies', () => {
    expect(
      guessLanguage('Ich habe die Bewerbung für Sie gesendet und wir warten auf eine Antwort.'),
    ).toBe('de-DE');
    expect(guessLanguage('I sent the application and we are waiting for a reply.')).toBe('en-US');
  });

  it('defaults to English when there is nothing to go on', () => {
    expect(guessLanguage('')).toBe('en-US');
    expect(guessLanguage('OK 42')).toBe('en-US');
  });
});
