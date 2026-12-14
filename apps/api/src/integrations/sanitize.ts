/**
 * Best-effort HTML-to-plain-text sanitization for imported Gmail bodies. It
 * removes `<script>`/`<style>` blocks, all tags, and decodes the most common
 * character entities, then collapses whitespace. It is not a full HTML parser;
 * the honest limit is that content is reduced to text and re-verified by its
 * SHA-256 after sanitization.
 */
export function sanitizeHtmlBody(html: string): string {
  let text = html;
  // Drop script/style blocks (including their content) first.
  text = text.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');
  text = text.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');
  // Drop all remaining tags.
  text = text.replace(/<[^>]+>/g, ' ');
  // Decode the most common entities.
  text = text.replace(/&nbsp;/gi, ' ');
  text = text.replace(/&amp;/gi, '&');
  text = text.replace(/&lt;/gi, '<');
  text = text.replace(/&gt;/gi, '>');
  text = text.replace(/&quot;/gi, '"');
  text = text.replace(/&#39;/gi, "'");
  text = text.replace(/&[a-z0-9#]+;/gi, ' ');
  return text.replace(/\s+/g, ' ').trim();
}
