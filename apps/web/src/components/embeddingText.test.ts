import { describe, it, expect } from 'vitest';
import type { EmbeddingStatus } from '@alter-ego/shared';
import { isBusy, searchSummary } from './embeddingText';

function status(over: Partial<EmbeddingStatus>): EmbeddingStatus {
  return {
    state: 'ready',
    model: { name: 'm', sizeBytes: 135_000_000 },
    passages: 10,
    embedded: 10,
    indexing: false,
    ...over,
  };
}

describe('embedding settings text', () => {
  it('says only keyword search is on when the model is missing', () => {
    expect(searchSummary(status({ state: 'missing' }))).toMatch(/Only keyword search/);
  });

  it('shows download progress in megabytes', () => {
    const text = searchSummary(
      status({
        state: 'downloading',
        download: { receivedBytes: 50_000_000, totalBytes: 135_000_000 },
      }),
    );
    expect(text).toBe('Downloading the model: 50 MB of 135 MB.');
  });

  it('shows indexing progress while keyword search keeps working', () => {
    expect(searchSummary(status({ embedded: 4, indexing: true }))).toMatch(/Indexing 4 of 10/);
  });

  it('reports meaning search on once everything is indexed', () => {
    expect(searchSummary(status({}))).toMatch(/on, in English and German/);
  });

  it('polls only while something is running', () => {
    expect(isBusy(status({ state: 'downloading' }))).toBe(true);
    expect(isBusy(status({ embedded: 3, indexing: true }))).toBe(true);
    expect(isBusy(status({}))).toBe(false);
    expect(isBusy(status({ state: 'missing', passages: 5, embedded: 0 }))).toBe(false);
    expect(isBusy(null)).toBe(false);
  });
});
