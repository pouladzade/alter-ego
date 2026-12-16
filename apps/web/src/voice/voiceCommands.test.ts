import { describe, it, expect } from 'vitest';
import { interpretTranscript } from './voiceCommands';

describe('interpretTranscript', () => {
  it('recognises whole-utterance commands in English and German', () => {
    expect(interpretTranscript('Stop.')).toBe('stop');
    expect(interpretTranscript(' Stopp! ')).toBe('stop');
    expect(interpretTranscript('Pause autopilot')).toBe('pause-autopilot');
    expect(interpretTranscript('Autopilot pausieren.')).toBe('pause-autopilot');
    expect(interpretTranscript('Mute')).toBe('mute');
  });

  it('treats a sentence that merely contains a command word as text', () => {
    expect(interpretTranscript('please do not stop applying to jobs')).toBeNull();
    expect(interpretTranscript('stop applying to jobs in Berlin')).toBeNull();
    expect(interpretTranscript('')).toBeNull();
  });
});
