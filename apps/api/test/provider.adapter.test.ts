import { describe, it, expect } from 'vitest';
import { modelUsageFromTurn } from '../src/provider/provider-adapter';

describe('modelUsageFromTurn', () => {
  it('records usage only when model and both token counts were observed', () => {
    expect(modelUsageFromTurn({ model: 'gpt-test', inputTokens: 7, outputTokens: 3 })).toEqual({
      model: 'gpt-test',
      inputTokens: 7,
      outputTokens: 3,
    });
  });

  it('returns null for partial usage (missing model or a token count)', () => {
    // Model present but no token counts.
    expect(
      modelUsageFromTurn({ model: 'gpt-test', inputTokens: null, outputTokens: null }),
    ).toBeNull();
    // Token counts present but no model.
    expect(modelUsageFromTurn({ model: null, inputTokens: 7, outputTokens: 3 })).toBeNull();
    // One token count missing.
    expect(
      modelUsageFromTurn({ model: 'gpt-test', inputTokens: 7, outputTokens: null }),
    ).toBeNull();
    // Nothing observed.
    expect(modelUsageFromTurn({ model: null, inputTokens: null, outputTokens: null })).toBeNull();
  });
});
