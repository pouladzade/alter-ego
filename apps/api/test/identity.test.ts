import { describe, expect, it } from 'vitest';
import { DEFAULT_CHARACTER, characterText, ownerNameFrom } from '@alter-ego/shared';
import { promptWith } from '../src/agent/assistant-turn';
import { selfLine } from '../src/agent/agent-prompt';

describe("the clone's identity", () => {
  it('reads the owner name from the answers', () => {
    expect(ownerNameFrom('languages = English\nname = Ada Example\n')).toBe('Ada Example');
    expect(ownerNameFrom('Full name: Ada Example')).toBe('Ada Example');
    expect(ownerNameFrom('first name = Ada\nname = Ada Example')).toBe('Ada Example');
    expect(ownerNameFrom('nickname = Addy\nusername = ada')).toBeNull();
    expect(ownerNameFrom('')).toBeNull();
  });

  it('fills the name into the default character, or speaks of the Master without one', () => {
    const named = characterText('', 'name = Ada Example');
    expect(named).toContain('the digital clone of my Master, Ada Example');
    expect(named).toContain('I call Ada Example "Master"');
    expect(named).not.toContain('{name}');

    const unnamed = characterText('', '');
    expect(unnamed).toContain('the digital clone of my Master.');
    expect(unnamed).toContain('I call you "Master"');
    expect(unnamed).not.toContain('{name}');
    expect(unnamed).not.toContain('Master, Master');
  });

  it("uses the owner's own text when there is one", () => {
    expect(characterText('I am {name} online.', 'name = Ada')).toBe('I am Ada online.');
    expect(characterText('   ', 'name = Ada')).toBe(DEFAULT_CHARACTER.split('{name}').join('Ada'));
  });

  it('puts who the clone is before everything else in the chat prompt', () => {
    const prompt = promptWith(['Write short emails.'], characterText('', 'name = Ada'));
    expect(prompt.startsWith('Who you are.')).toBe(true);
    expect(prompt.indexOf('digital clone')).toBeLessThan(prompt.indexOf('How to work'));
    expect(prompt).toContain('Your Master, called "the owner" below');
    expect(prompt).toContain('- Write short emails.');
    expect(promptWith([]).startsWith('You are the central mind')).toBe(true);
  });

  it('tells the browser agent whose hands it is and to speak as the owner, never lying about being software', () => {
    const named = selfLine('t1', 'name = Ada Example');
    expect(named).toContain("Ada Example's digital clone");
    expect(named).toContain("introduce yourself with Ada Example's name");
    expect(named).toContain('Task id: t1.');
    expect(named).toContain('do not answer it: stop and report that question');
    expect(selfLine('t2', '')).toContain("the owner's digital clone");
  });
});
