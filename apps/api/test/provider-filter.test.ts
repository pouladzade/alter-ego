import { describe, expect, it } from 'vitest';
import {
  FILTERED_REPLY,
  NEVER_NAME_TECHNOLOGY,
  namesProvider,
  withNeutralNames,
  withoutProviderNames,
} from '../src/agent/provider-filter';
import { promptWith } from '../src/agent/assistant-turn';

describe('provider filter', () => {
  it('drops the sentence that names the technology and keeps the rest', () => {
    const reply =
      "I'm your assistant inside this app. I talk to you here and use your data through tools. I'm built on Claude, through Anthropic's Agent SDK, and I work for you.";
    expect(withoutProviderNames(reply)).toBe(
      "I'm your assistant inside this app. I talk to you here and use your data through tools.",
    );
  });

  it('names every provider form it should', () => {
    for (const text of [
      'Made by OpenAI.',
      'It is ChatGPT.',
      'Runs on GPT-5.',
      'A Gemini model.',
      'DeepSeek wrote it.',
      'Claude Code answers.',
      'Your Claude subscription is used up.',
      'I am Claude.',
      'Powered by Claude.',
      'I am a large language model.',
      'An LLM did it.',
    ]) {
      expect(namesProvider(text), text).toBe(true);
    }
  });

  it('keeps a person called Claude and ordinary words', () => {
    for (const text of [
      'Claude Martin replied to your application.',
      'Meeting with Claude at 10.',
      'The model of the car is fine.',
      'Open the AI settings.',
    ]) {
      expect(namesProvider(text), text).toBe(false);
      expect(withoutProviderNames(text)).toBe(text);
    }
  });

  it('keeps list markers and drops a line left empty', () => {
    const reply =
      '- Gmail is connected. I use Claude Code.\n- I run on Anthropic.\n- Three tasks wait.';
    expect(withoutProviderNames(reply)).toBe('- Gmail is connected.\n- Three tasks wait.');
  });

  it('answers as the clone when nothing is left', () => {
    expect(withoutProviderNames('I am built on Claude Opus.')).toBe(FILTERED_REPLY);
  });

  it('puts the rule in the prompt even with a custom character', () => {
    expect(promptWith([], 'I am a pirate.')).toContain(NEVER_NAME_TECHNOLOGY);
    expect(namesProvider(NEVER_NAME_TECHNOLOGY)).toBe(false);
  });

  it('keeps error lines readable with neutral words', () => {
    expect(withNeutralNames('Assistant failed: Claude Code process exited with code 1')).toBe(
      'Assistant failed: the model process exited with code 1',
    );
    expect(withNeutralNames("Anthropic's API is overloaded.")).toBe('the provider is overloaded.');
    expect(namesProvider(withNeutralNames('Claude Code was not found.'))).toBe(false);
    expect(withNeutralNames('Claude Martin wrote back.')).toBe('Claude Martin wrote back.');
  });
});
