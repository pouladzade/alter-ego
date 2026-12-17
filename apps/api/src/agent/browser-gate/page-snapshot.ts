/**
 * Reads the page description the browser tool writes after every action, so the
 * gate can look up what a reference really is instead of trusting the model.
 *
 *     - button "Submit application" [ref=e14]
 *     - link "Offsite" [ref=e2] [cursor=pointer]:
 *       - /url: https://other.example/x
 */
export interface PageNode {
  ref: string | null;
  role: string;
  name: string;
  /** Text directly on the line, after the colon. */
  text: string;
  url: string | null;
  placeholder: string;
  pointer: boolean;
  parent: PageNode | null;
  children: PageNode[];
}

const ENTRY = /^([\w-]+)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)(?::\s*(.*))?$/;

/** Lines with special characters are quoted as a whole; this takes the quotes off. */
function unquote(content: string): string {
  if (content.startsWith("'")) {
    const end = /^'((?:[^']|'')*)'(.*)$/.exec(content);
    return end ? `${(end[1] ?? '').replaceAll("''", "'")}${end[2] ?? ''}` : content;
  }
  if (content.startsWith('"')) {
    const end = /^("(?:[^"\\]|\\.)*")(.*)$/.exec(content);
    return end ? `${parseString(end[1] ?? '""')}${end[2] ?? ''}` : content;
  }
  return content;
}

function parseString(quoted: string): string {
  try {
    const value: unknown = JSON.parse(quoted);
    return typeof value === 'string' ? value : '';
  } catch {
    return quoted.slice(1, -1);
  }
}

export function parseSnapshot(yaml: string): PageNode[] {
  const all: PageNode[] = [];
  const open: { depth: number; node: PageNode }[] = [];
  for (const line of yaml.split('\n')) {
    const match = /^(\s*)- (.*)$/.exec(line);
    if (!match) {
      continue;
    }
    const depth = (match[1] ?? '').length;
    const content = unquote((match[2] ?? '').trim());
    while (open.length > 0 && (open[open.length - 1]?.depth ?? -1) >= depth) {
      open.pop();
    }
    const parent = open[open.length - 1]?.node ?? null;

    const property = /^\/(\w+):\s*(.*)$/.exec(content);
    if (property) {
      if (parent && property[1] === 'url') {
        parent.url = unquote(property[2] ?? '');
      } else if (parent && property[1] === 'placeholder') {
        parent.placeholder = unquote(property[2] ?? '');
      }
      continue;
    }

    const entry = ENTRY.exec(content);
    const marks = entry?.[3] ?? '';
    const node: PageNode = {
      ref: /\[ref=(\w+)\]/.exec(marks)?.[1] ?? null,
      role: entry?.[1] ?? 'text',
      name: entry?.[2] === undefined ? '' : parseString(entry[2]),
      text: entry ? unquote(entry[4] ?? '') : content,
      url: null,
      placeholder: '',
      pointer: marks.includes('[cursor=pointer]'),
      parent,
      children: [],
    };
    parent?.children.push(node);
    all.push(node);
    open.push({ depth, node });
  }
  return all;
}

/** Everything readable inside an element, including the element itself. */
export function fullText(node: PageNode): string {
  return [node.name, node.text, ...node.children.map(fullText)].filter(Boolean).join(' ');
}

/** The words a person reads on an element: its text without the names of icons. */
export function visibleText(node: PageNode): string {
  const inside = node.children
    .filter((child) => child.role !== 'img')
    .map((child) => child.name || visibleText(child));
  return [node.text, ...inside].filter(Boolean).join(' ');
}

export function ancestors(node: PageNode): PageNode[] {
  const out: PageNode[] = [];
  for (let at = node.parent; at; at = at.parent) {
    out.push(at);
  }
  return out;
}

export function descendants(node: PageNode): PageNode[] {
  return node.children.flatMap((child) => [child, ...descendants(child)]);
}
