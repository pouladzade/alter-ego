import { execFile } from 'node:child_process';

/** Runs a local program and resolves to what it printed. Tests put a fake in its place. */
export interface ProcessRunner {
  run(executable: string, args: string[], timeoutMs: number): Promise<string>;
}

const MAX_STDOUT_BYTES = 8 * 1024 * 1024;

export const localRunner: ProcessRunner = {
  run(executable, args, timeoutMs) {
    return new Promise<string>((resolve, reject) => {
      execFile(
        executable,
        args,
        { timeout: timeoutMs, maxBuffer: MAX_STDOUT_BYTES },
        (err, stdout) => {
          if (err) {
            const failure: Error = err;
            reject(failure);
            return;
          }
          resolve(stdout);
        },
      );
    });
  },
};

/**
 * Describes a failed local command without including its stdout/stderr, so no
 * audio or transcript text is ever echoed into an error message.
 */
export function describeFailure(program: string, err: unknown): string {
  const error = err instanceof Error ? err : new Error(String(err));
  const withCode = error as Error & { code?: unknown; killed?: unknown };
  if (withCode.killed === true) {
    return `${program} did not finish within its time limit`;
  }
  if (withCode.code === 'ENOENT') {
    return `${program} executable not found on this system`;
  }
  if (typeof withCode.code === 'number') {
    return `${program} failed (exit code ${withCode.code})`;
  }
  if (typeof withCode.code === 'string') {
    return `${program} failed (${withCode.code})`;
  }
  return `${program} failed`;
}
