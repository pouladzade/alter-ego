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

/** Plays one sound file to its end, or until it is stopped. */
export async function playSound(
  file: ArrayBuffer,
  signal: AbortSignal,
  events: { onStart: () => void; onLevel: (level: number) => void },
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
  const sound = await audio.decodeAudioData(file);
  if (signal.aborted) return;
  const source = audio.createBufferSource();
  const meter = audio.createAnalyser();
  meter.fftSize = 512;
  source.buffer = sound;
  source.connect(meter).connect(audio.destination);
  const samples = new Float32Array(meter.fftSize);
  await new Promise<void>((resolve) => {
    const measure = setInterval(() => {
      meter.getFloatTimeDomainData(samples);
      events.onLevel(loudness(samples));
    }, 50);
    const stop = () => source.stop();
    source.onended = () => {
      clearInterval(measure);
      signal.removeEventListener('abort', stop);
      source.disconnect();
      meter.disconnect();
      resolve();
    };
    signal.addEventListener('abort', stop);
    source.start();
    events.onStart();
  });
}
