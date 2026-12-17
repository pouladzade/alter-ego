import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RichText } from './RichText';

const html = (text: string): string => renderToStaticMarkup(createElement(RichText, { text }));

describe('the words of the clone', () => {
  it('shows tables, bold text and links instead of their signs', () => {
    const out = html(
      '**Sent 2**\n\n| Name | Role |\n|---|---|\n| [Ada](https://www.example.org/in/ada/) | Manager |',
    );
    expect(out).toContain('<strong>Sent 2</strong>');
    expect(out).toContain('<td>Manager</td>');
    expect(out).toContain(
      'href="https://www.example.org/in/ada/" target="_blank" rel="noreferrer"',
    );
    expect(out).not.toMatch(/\*\*|\|/);
  });

  it('never runs or loads what a website slipped into the text', () => {
    const out = html(
      '<script>alert(1)</script>\n\n![x](https://evil.example/p.png) [go](javascript:alert(1))',
    );
    expect(out).not.toMatch(/<script|<img|evil\.example|javascript:/);
  });
});
