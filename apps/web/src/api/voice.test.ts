import { describe, it, expect, vi, afterEach } from 'vitest';
import { setCsrfToken, clearCsrfToken } from './client';
import { transcribeAudio, fetchVoiceStatus } from './voice';

describe('voice api', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearCsrfToken();
  });

  it('posts the raw clip with its media type and the CSRF token', async () => {
    setCsrfToken('tok');
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve({ text: 'hello' }) });
    vi.stubGlobal('fetch', fetchMock);
    const clip = new Blob(['x'], { type: 'audio/webm;codecs=opus' });
    const result = await transcribeAudio(clip);
    expect(result.text).toBe('hello');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/voice/transcribe');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(clip);
    expect(init.headers).toEqual({ 'Content-Type': 'audio/webm', 'X-CSRF-Token': 'tok' });
  });

  it('surfaces the server message when transcription fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 415,
        json: () => Promise.resolve({ message: 'unsupported audio' }),
      }),
    );
    await expect(transcribeAudio(new Blob(['x'], { type: 'audio/webm' }))).rejects.toThrow(
      'transcription failed (415): unsupported audio',
    );
  });

  it('parses the status report', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ available: false, reason: 'whisper not found' }),
      }),
    );
    expect((await fetchVoiceStatus()).reason).toBe('whisper not found');
  });
});
