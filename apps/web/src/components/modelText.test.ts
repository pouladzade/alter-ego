import { describe, expect, it } from 'vitest';
import { loginText, modelName, withExpert } from './modelText';

describe('model and account', () => {
  it('says which login is used, and when the owner has to act', () => {
    expect(loginText({ login: 'subscription', plan: 'Example Plan' })).toEqual({
      text: 'Uses the Claude Code on this computer with your subscription (Example Plan). No API key is needed.',
      problem: false,
    });
    for (const login of ['api_key', 'signed_out', 'missing', 'unknown'] as const) {
      expect(loginText({ login, plan: null }).problem).toBe(true);
    }
  });

  it('shows the id of a model that is no longer offered', () => {
    const models = [{ id: 'm-1', name: 'One', description: '', older: false }];
    expect(modelName({ models }, 'm-1')).toBe('One');
    expect(modelName({ models }, 'm-0')).toBe('m-0');
  });

  it('changes one expert and takes the change back', () => {
    const start = { chat: null, experts: 'm-1', each: { email: 'm-1' } };
    const changed = withExpert(start, 'jobs', 'm-2');
    expect(changed.each).toEqual({ email: 'm-1', jobs: 'm-2' });
    expect(withExpert(changed, 'jobs', null)).toEqual(start);
  });
});
