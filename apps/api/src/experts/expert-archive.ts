import { EXPERT_FILE_MAX_BYTES } from '@alter-ego/shared';

/*
 * The `.expert` file: an ordinary, uncompressed tar archive with manifest.json
 * first and the rest under content/. Every file in it is text, so the owner can
 * read all of it. Nothing is ever written to disk from here.
 */

const BLOCK = 512;
const MAX_FILES = 200;
const PATH =
  /^(manifest\.json|content\/[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*)$/;
/** Longest path that fits into the plain header, so no extensions are needed. */
const MAX_PATH = 100;

export interface Unpacked {
  files: Map<string, Buffer>;
  problems: string[];
}

/** What is wrong with a path inside an expert, or null. */
export function pathProblem(path: string): string | null {
  if (path.length > MAX_PATH) {
    return `${path.slice(0, 60)}...: the path is longer than ${MAX_PATH} characters`;
  }
  return PATH.test(path)
    ? null
    : `${path}: only manifest.json and plain file names under content/ belong in an expert`;
}

/** Size, names and text: what must hold for every expert the owner brings in. */
export function checkFiles(files: Map<string, Buffer>): string[] {
  const problems: string[] = [];
  let total = 0;
  if (files.size > MAX_FILES) {
    problems.push(`the expert has more than ${MAX_FILES} files`);
  }
  for (const [path, bytes] of files) {
    const wrong = pathProblem(path);
    if (wrong) problems.push(wrong);
    total += bytes.length;
    if (!isText(bytes)) problems.push(`${path}: is not a text file`);
  }
  if (total > EXPERT_FILE_MAX_BYTES) {
    problems.push(`the expert is larger than ${EXPERT_FILE_MAX_BYTES / 1_000_000} MB`);
  }
  return problems;
}

function isText(bytes: Buffer): boolean {
  try {
    return !new TextDecoder('utf-8', { fatal: true }).decode(bytes).includes('\0');
  } catch {
    return false;
  }
}

function header(path: string, size: number): Buffer {
  const block = Buffer.alloc(BLOCK);
  const octal = (value: number, length: number): string =>
    `${value.toString(8).padStart(length - 1, '0')}\0`;
  block.write(path, 0, 'utf8');
  block.write(octal(0o644, 8), 100);
  block.write(octal(0, 8), 108);
  block.write(octal(0, 8), 116);
  block.write(octal(size, 12), 124);
  // No date: the same files always give the same archive.
  block.write(octal(0, 12), 136);
  block.write(' '.repeat(8), 148);
  block.write('0', 156);
  block.write('ustar\0' + '00', 257);
  block.write(`${checksum(block).toString(8).padStart(6, '0')}\0 `, 148);
  return block;
}

function checksum(block: Buffer): number {
  let sum = 0;
  for (let i = 0; i < BLOCK; i += 1) {
    sum += i >= 148 && i < 156 ? 32 : (block[i] ?? 0);
  }
  return sum;
}

export function packExpert(files: Map<string, Buffer>): Buffer {
  const names = [...files.keys()].sort((a, b) =>
    a === 'manifest.json' ? -1 : b === 'manifest.json' ? 1 : a < b ? -1 : 1,
  );
  const parts: Buffer[] = [];
  for (const name of names) {
    const bytes = files.get(name) ?? Buffer.alloc(0);
    parts.push(header(name, bytes.length), bytes);
    parts.push(Buffer.alloc((BLOCK - (bytes.length % BLOCK)) % BLOCK));
  }
  return Buffer.concat([...parts, Buffer.alloc(BLOCK * 2)]);
}

const text = (block: Buffer, from: number, length: number): string =>
  block
    .subarray(from, from + length)
    .toString('utf8')
    .replace(/\0.*$/s, '');

/** Reads an archive in memory. Says what is wrong instead of throwing. */
export function unpackExpert(archive: Buffer): Unpacked {
  const files = new Map<string, Buffer>();
  const bad = (problem: string): Unpacked => ({ files: new Map(), problems: [problem] });
  const notArchive = 'this is not an .expert file (a tar archive with manifest.json)';
  let ended = false;
  for (let at = 0; at + BLOCK <= archive.length;) {
    const block = archive.subarray(at, at + BLOCK);
    at += BLOCK;
    if (block.every((byte) => byte === 0)) {
      ended = true;
      break;
    }
    const size = parseInt(text(block, 124, 12).trim() || '0', 8);
    if (
      text(block, 257, 5) !== 'ustar' ||
      parseInt(text(block, 148, 8).trim(), 8) !== checksum(block) ||
      !Number.isInteger(size) ||
      size < 0
    ) {
      return bad(notArchive);
    }
    if (at + size > archive.length) {
      return bad('the file is cut off');
    }
    const body = archive.subarray(at, at + size);
    at += Math.ceil(size / BLOCK) * BLOCK;
    // Only the two newer tar formats keep more of the path here.
    const prefix = text(block, 257, 6) === 'ustar' ? text(block, 345, 155) : '';
    const name = `${prefix ? `${prefix}/` : ''}${text(block, 0, 100)}`.replace(/^\.\//, '');
    const type = String.fromCharCode(block[156] ?? 0);
    if (type === '5' || type === 'g') {
      continue;
    }
    if (type === 'x') {
      // Dates and owners are of no interest; a hidden other name would be.
      if (/(^|\n)\d+ (path|linkpath|size)=/.test(body.toString('utf8'))) {
        return bad('the archive uses file names that are too long');
      }
      continue;
    }
    if (type !== '0' && type !== '\0') {
      return bad(`${name}: only ordinary files are allowed, no links`);
    }
    if (files.has(name)) {
      return bad(`${name}: is in the archive twice`);
    }
    if (files.size >= MAX_FILES) {
      return bad(`the expert has more than ${MAX_FILES} files`);
    }
    files.set(name, Buffer.from(body));
  }
  if (files.size === 0 || !ended) {
    return bad(files.size === 0 ? notArchive : 'the file is cut off');
  }
  const inner = withoutTopFolder(files);
  return { files: inner, problems: checkFiles(inner) };
}

/** Packing a whole folder puts its name in front of every path. */
export function withoutTopFolder(files: Map<string, Buffer>): Map<string, Buffer> {
  const names = [...files.keys()];
  const top = names[0]?.split('/')[0] ?? '';
  return !files.has('manifest.json') &&
    files.has(`${top}/manifest.json`) &&
    names.every((name) => name.startsWith(`${top}/`))
    ? new Map([...files].map(([name, bytes]) => [name.slice(top.length + 1), bytes]))
    : files;
}
