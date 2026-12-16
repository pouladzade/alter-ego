import { describe, expect, it } from 'vitest';
import { pickVoice } from './useSpokenReplies';

const voice = (lang: string, name = lang) => ({ lang, name }) as SpeechSynthesisVoice;

describe('pickVoice', () => {
  const voices = [voice('en_GB', 'british'), voice('de-DE', 'german'), voice('en-US', 'american')];

  it('prefers an exact language match', () => {
    expect(pickVoice(voices, 'en-US')?.name).toBe('american');
  });

  it('falls back to the same language in another region', () => {
    expect(pickVoice([voice('de-AT', 'austrian')], 'de-DE')?.name).toBe('austrian');
  });

  it('accepts underscore tags from the engine', () => {
    expect(pickVoice(voices, 'en-GB')?.name).toBe('british');
  });

  it('returns nothing when the language is not installed', () => {
    expect(pickVoice([voice('fr-FR')], 'de-DE')).toBeUndefined();
  });
});
