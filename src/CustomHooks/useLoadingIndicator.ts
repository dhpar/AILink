import { useEffect, useState } from 'react';

export const DEFAULT_LOADING_FRAMES = ['.', '..', '...'] as const;

/** Returns an animated "Loading..." style string while `active` is true. */
export function useLoadingIndicator(
  active: boolean,
  label = 'Loading',
  frames: readonly string[] = DEFAULT_LOADING_FRAMES,
  intervalMs = 400,
): string {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (!active) {
      setFrame(0);
      return;
    }
    if (frames.length <= 1) return;

    const interval = setInterval(() => {
      setFrame((current) => (current + 1) % frames.length);
    }, intervalMs);

    return () => clearInterval(interval);
  }, [active, frames.length, intervalMs]);

  return active ? `${label}${frames[frame] ?? ''}` : '';
}
