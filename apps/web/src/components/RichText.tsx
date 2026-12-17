import type { JSX } from 'react';
import Markdown from 'react-markdown';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const components: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="rich-table" role="region" aria-label="Table" tabIndex={0}>
      <table>{children}</table>
    </div>
  ),
};

/**
 * What the clone writes, with its lists, tables and links. HTML in the text stays text, and
 * pictures are left out: loading one would tell another computer that the owner read this.
 */
export function RichText({ text }: { text: string }): JSX.Element {
  return (
    <div className="rich">
      <Markdown remarkPlugins={[remarkGfm]} disallowedElements={['img']} components={components}>
        {text}
      </Markdown>
    </div>
  );
}
