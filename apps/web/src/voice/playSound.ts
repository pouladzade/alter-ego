let context: AudioContext | null = null;

export function canPlaySound(): boolean {
  return typeof window !== 'undefined' && 'AudioContext' in window;
}

/** How loud the sound is at this moment, between 0 and 1. */
function loudness(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  // Speech rarely goes over a quarter of the full range on average.
  return Math.min(1, Math.sqrt(sum / samples.length) * 4);
}

/**
 * Plays one sound file to its end, or until it is stopped. `speed` above 1 reads faster;
 * the sound goes through an audio element, which keeps the pitch of the voice at any speed.
 */
export async function playSound(
  file: ArrayBuffer,
  signal: AbortSignal,
  events: { onStart: () => void; onLevel: (level: number) => void },
  speed = 1,
): Promise<void> {
  context ??= new AudioContext();
  const audio = context;
  if (audio.state === 'suspended') {
    // Without a click or key press on the page, browsers never answer this.
    const allowed = await Promise.race([
      audio.resume().then(() => true),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1000)),
    ]);
    if (!allowed) throw new Error('The browser allows sound only after a click on this page.');
  }
  if (signal.aborted) return;
  const url = URL.createObjectURL(new Blob([file], { type: 'audio/wav' }));
  const player = new Audio(url);
  player.playbackRate = speed;
  player.preservesPitch = true;
  const source = audio.createMediaElementSource(player);
  const meter = audio.createAnalyser();
  meter.fftSize = 512;
  source.connect(meter).connect(audio.destination);
  const samples = new Float32Array(meter.fftSize);
  try {
    await new Promise<void>((resolve, reject) => {
      const measure = setInterval(() => {
        meter.getFloatTimeDomainData(samples);
        events.onLevel(loudness(samples));
      }, 50);
      const finish = (problem?: Error) => {
        clearInterval(measure);
        signal.removeEventListener('abort', stop);
        player.onended = null;
        player.onerror = null;
        if (problem) reject(problem);
        else resolve();
      };
      const stop = () => {
        player.pause();
        finish();
      };
      player.onended = () => finish();
      player.onerror = () => finish(new Error('The sound of the voice could not be played.'));
      signal.addEventListener('abort', stop);
      player.play().then(events.onStart, (error: unknown) => {
        finish(error instanceof Error ? error : new Error(String(error)));
      });
    });
  } finally {
    source.disconnect();
    meter.disconnect();
    player.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}
