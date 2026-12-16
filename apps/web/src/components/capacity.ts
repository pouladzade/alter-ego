import type { AgentSettings } from '@alter-ego/shared';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CapacityStatus {
  usedToday: number;
  capReached: boolean;
  /** Seconds until the next submission is allowed; 0 when ready now. */
  nextInSeconds: number;
  onBreak: boolean;
  breakRemainingSeconds: number;
}

/**
 * Mirrors the server's submission limits (daily cap, pacing and the break rule)
 * from the already-loaded task timestamps so the board meter can show them
 * without changing any agent behavior. `submissionTimesMs` is expected newest
 * first.
 */
export function capacityStatus(
  settings: Pick<AgentSettings, 'dailyCap' | 'pacingSeconds' | 'breakAfter' | 'breakMinutes'>,
  submissionTimesMs: readonly number[],
  nowMs: number,
): CapacityStatus {
  const now = new Date(nowMs);
  const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const usedToday = submissionTimesMs.filter((time) => time >= dayStart).length;
  const capReached = usedToday >= settings.dailyCap;

  const recent = submissionTimesMs.filter((time) => time >= nowMs - DAY_MS);
  const last = recent[0];

  let nextInSeconds = 0;
  let onBreak = false;
  let breakRemainingSeconds = 0;

  if (last !== undefined) {
    const sincePause = (nowMs - last) / 1000;
    if (sincePause < settings.pacingSeconds) {
      nextInSeconds = Math.max(0, Math.ceil(settings.pacingSeconds - sincePause));
    }

    const gapLimitMs = settings.breakMinutes * 60 * 1000;
    let batch = 1;
    for (let i = 1; i < recent.length; i++) {
      const newer = recent[i - 1] ?? 0;
      const older = recent[i] ?? 0;
      if (newer - older >= gapLimitMs) break;
      batch += 1;
    }
    const sinceBreakMs = nowMs - last;
    if (batch >= settings.breakAfter && sinceBreakMs < gapLimitMs) {
      onBreak = true;
      breakRemainingSeconds = Math.max(0, Math.ceil((gapLimitMs - sinceBreakMs) / 1000));
    }
  }

  return { usedToday, capReached, nextInSeconds, onBreak, breakRemainingSeconds };
}
