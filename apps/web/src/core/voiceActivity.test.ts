import { afterEach, describe, expect, it } from 'vitest';
import {
  getVoiceLevel,
  getVoiceMode,
  reportLevel,
  resetVoiceActivity,
  setListening,
  setSpeaking,
  SPEAKING_FLOOR,
} from './voiceActivity';

afterEach(() => resetVoiceActivity());

describe('voiceActivity', () => {
  it('is quiet until the voice code reports something', () => {
    expect(getVoiceMode()).toBe('off');
    expect(getVoiceLevel()).toBe(0);
    reportLevel(0.8, 0);
    expect(getVoiceLevel(0)).toBe(0);
  });

  it('follows the reported microphone level and fades it', () => {
    setListening(true);
    reportLevel(0.8, 1000);
    expect(getVoiceMode()).toBe('listening');
    expect(getVoiceLevel(1000)).toBeCloseTo(0.8, 5);
    expect(getVoiceLevel(1500)).toBeLessThan(0.1);
    setListening(false);
    expect(getVoiceMode()).toBe('off');
  });

  it('keeps a floor while a reply is read aloud and pulses on word timing', () => {
    setSpeaking(true);
    expect(getVoiceMode()).toBe('speaking');
    expect(getVoiceLevel(performance.now() + 5000)).toBe(SPEAKING_FLOOR);
    reportLevel(0.7, 100);
    expect(getVoiceLevel(100)).toBeCloseTo(0.7, 5);
    setSpeaking(false);
    expect(getVoiceMode()).toBe('off');
  });

  it('does not end speech when the microphone stops', () => {
    setSpeaking(true);
    setListening(false);
    expect(getVoiceMode()).toBe('speaking');
  });
});
