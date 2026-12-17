import { readFileSync } from 'node:fs';
import { WindowLog } from './log';

/*
 * Writes one line into the log of the window from open-window.sh, which has no other way to
 * say that the window could not start:
 *   note.js <level> <message> [file whose last lines go with it]
 * It runs as plain Node (ELECTRON_RUN_AS_NODE), so it works when Electron itself cannot.
 */

const [level = 'info', message = '', file] = process.argv.slice(2);
let lastLines: string[] | undefined;
if (file !== undefined) {
  try {
    lastLines = readFileSync(file, 'utf8').trim().split('\n').slice(-30);
  } catch {
    lastLines = undefined;
  }
}
const known = ['debug', 'info', 'warn', 'error'] as const;
new WindowLog().write(
  known.find((l) => l === level) ?? 'info',
  'start',
  message,
  lastLines ? { data: { lastLines } } : {},
);
