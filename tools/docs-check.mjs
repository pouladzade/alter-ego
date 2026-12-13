// Documentation checks: Markdown relative-link resolution and Mermaid syntax.
//
// Usage: node tools/docs-check.mjs
//
// Walks every Markdown file under the repository (excluding node_modules,
// .git, dist, coverage) and:
//   1. Verifies every relative Markdown link target resolves to a file.
//   2. Parses every ```mermaid fence with mermaid.parse to catch syntax errors.

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Mermaid's DOMPurify integration expects a browser-like window. Provide a
// jsdom-backed global before importing mermaid so `parse` works headless.
const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const { default: mermaid } = await import('mermaid');
mermaid.initialize({ startOnLoad: false });

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage', '.husky']);

function collectMarkdown(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      collectMarkdown(full, out);
    } else if (entry.name.endsWith('.md')) {
      out.push(full);
    }
  }
  return out;
}

function extractRelativeLinks(text) {
  const links = [];
  const re = /\[[^\]]*\]\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const target = m[1].trim();
    if (target.startsWith('http://') || target.startsWith('https://')) continue;
    if (target.startsWith('mailto:')) continue;
    if (target.startsWith('#')) continue;
    // Strip an optional anchor suffix.
    const path = target.split('#')[0];
    if (path === '') continue;
    links.push({ target, path });
  }
  return links;
}

function extractMermaidBlocks(text) {
  const blocks = [];
  const re = /```mermaid\s*\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    blocks.push(m[1]);
  }
  return blocks;
}

const mdFiles = collectMarkdown(root, []);
let failures = 0;
let linkCount = 0;
let diagramCount = 0;

for (const file of mdFiles) {
  const text = readFileSync(file, 'utf8');

  for (const { target, path } of extractRelativeLinks(text)) {
    linkCount += 1;
    const resolved = resolve(dirname(file), path);
    if (!existsSync(resolved) || !statSync(resolved).isFile()) {
      console.error(
        `BROKEN LINK in ${relative(root, file)}: [${target}] -> ${path} (resolved ${relative(root, resolved)})`,
      );
      failures += 1;
    }
  }

  for (const block of extractMermaidBlocks(text)) {
    diagramCount += 1;
    try {
      await mermaid.parse(block);
    } catch (err) {
      console.error(
        `MERMAID ERROR in ${relative(root, file)}:\n${block}\n  ${err instanceof Error ? err.message : String(err)}`,
      );
      failures += 1;
    }
  }
}

console.log(
  `docs-check: ${mdFiles.length} files, ${linkCount} relative links, ${diagramCount} mermaid diagrams`,
);

if (failures > 0) {
  console.error(`docs-check failed with ${failures} problem(s).`);
  process.exit(1);
}

console.log('docs-check passed.');
