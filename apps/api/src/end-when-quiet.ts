const LOOK_MS = 1000;

/** Calls `end` once, as soon as nothing is in hand. */
export function endWhenQuiet(quiet: () => boolean, end: () => void, everyMs = LOOK_MS): void {
  if (quiet()) {
    end();
    return;
  }
  const timer = setInterval(() => {
    if (!quiet()) return;
    clearInterval(timer);
    end();
  }, everyMs);
}
