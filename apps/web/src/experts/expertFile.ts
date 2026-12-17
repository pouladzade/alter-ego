import type { ExpertSourceInput, ExpertTextFile } from '@alter-ego/shared';

/** What a file of an expert is for, in the owner's words. */
export function purposeOf(path: string, files: readonly ExpertTextFile[]): string {
  if (path === 'manifest.json') {
    return 'What the expert is: its name, websites, tasks, final buttons and suggested limits.';
  }
  if (path === 'content/instructions.md') return 'How it works, in words. The clone reads this.';
  const name = path.replace(/^content\//, '');
  const expert = manifestOf(files);
  const task = expert?.tasks?.find((t) => t.input === name || t.result === name);
  if (task) {
    return task.input === name
      ? `The form you fill in for "${task.title ?? task.id ?? ''}".`
      : `What it reports back from "${task.title ?? task.id ?? ''}".`;
  }
  if (expert?.settings === name) return 'The fields on its Settings tab.';
  if (expert?.reports?.includes(name)) return 'One report on its Reports tab.';
  return 'Not used by manifest.json yet.';
}

interface ManifestPart {
  tasks?: { id?: string; title?: string; input?: string; result?: string }[];
  settings?: string;
  reports?: string[];
}

function manifestOf(files: readonly ExpertTextFile[]): ManifestPart | null {
  try {
    const parsed = JSON.parse(files.find((f) => f.path === 'manifest.json')?.text ?? '') as {
      expert?: ManifestPart;
    } | null;
    const expert = parsed?.expert;
    return expert && Array.isArray(expert.tasks ?? []) && Array.isArray(expert.reports ?? [])
      ? expert
      : null;
  } catch {
    return null;
  }
}

/** Problems name the file they are in, with or without `content/`. */
export function problemsIn(path: string, problems: readonly string[]): boolean {
  const short = path.replace(/^content\//, '');
  return problems.some(
    (p) =>
      p.startsWith(`${path}:`) ||
      p.startsWith(`${short}:`) ||
      p.startsWith(`${short}.`) ||
      (path === 'manifest.json' && p.startsWith('manifest.')),
  );
}

/** A new file's path as it belongs in an expert, or what is wrong with it. */
export function newPath(
  typed: string,
  files: readonly ExpertTextFile[],
): { path: string } | { error: string } {
  const path = `content/${typed
    .trim()
    .replace(/^\/+/, '')
    .replace(/^content\//, '')}`;
  if (!/^content(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+$/.test(path) || path.length > 100) {
    return {
      error: 'Use letters, digits, dots and hyphens, such as tasks/write.input.schema.json',
    };
  }
  return files.some((f) => f.path === path) ? { error: 'This file is already there.' } : { path };
}

export function sameFiles(a: readonly ExpertTextFile[], b: readonly ExpertTextFile[]): boolean {
  return (
    a.length === b.length &&
    a.every((file) => b.some((other) => other.path === file.path && other.text === file.text))
  );
}

/** A picked `.expert` file, or the files of a picked folder. */
export async function sourceFrom(picked: readonly File[]): Promise<ExpertSourceInput> {
  const [first] = picked;
  if (picked.length === 1 && first && !first.webkitRelativePath) {
    return { archive: base64(new Uint8Array(await first.arrayBuffer())) };
  }
  const own = picked.filter((file) => !/(^|\/)\./.test(file.webkitRelativePath));
  return {
    files: await Promise.all(
      own.map(async (file) => ({ path: file.webkitRelativePath, text: await file.text() })),
    ),
  };
}

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 8192) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
  }
  return btoa(binary);
}
