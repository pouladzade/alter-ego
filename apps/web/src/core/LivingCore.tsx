import { useEffect, useRef } from 'react';
import type { JSX } from 'react';
import type { CoreMood } from '../components/cortexState';
import { CoreRenderer } from './coreRenderer';

interface LivingCoreProps {
  mood: CoreMood;
  /** Large: the mesh around the sphere, as on the board. Small: the sphere only, as in the header. */
  size: 'large' | 'small';
  className?: string;
}

/**
 * The living core. It is decoration: the state is always written next to it,
 * so the element is hidden from assistive technology.
 */
export function LivingCore({ mood, size, className }: LivingCoreProps): JSX.Element {
  const host = useRef<HTMLSpanElement>(null);
  const renderer = useRef<CoreRenderer | null>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  useEffect(() => {
    const element = host.current;
    if (!element) return undefined;
    const core = new CoreRenderer(element, {
      mesh: size === 'large',
      maxRatio: size === 'large' ? 1.5 : 2,
    });
    core.setMood(moodRef.current);
    renderer.current = core;
    return () => {
      core.dispose();
      renderer.current = null;
    };
  }, [size]);

  useEffect(() => {
    renderer.current?.setMood(mood);
  }, [mood]);

  return (
    <span
      ref={host}
      className={`living-core living-core-${size}${className ? ` ${className}` : ''}`}
      data-mood={mood}
      aria-hidden="true"
    />
  );
}
