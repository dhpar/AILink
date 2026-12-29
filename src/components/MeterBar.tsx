import { Text } from 'ink';

export interface MeterSegment {
  /** Portion of the bar in the same units as `total`. */
  value: number;
  color?: string;
  /** Character used to draw this segment (default `█`). */
  char?: string;
}

interface IMeterBar {
  /** Units represented by the full bar width. */
  total: number;
  /** Segments in priority order; earlier segments win when rounding overflows. */
  segments: MeterSegment[];
  /** Width of the bar in terminal columns. */
  width: number;
  /** Character used for unused capacity (default `░`). */
  emptyChar?: string;
}

/**
 * Segmented block meter in the same style as the context bar. Used for any
 * "used / budget" readout (context window, prompt tokens, attempts, retries).
 */
export default function MeterBar({
  total,
  segments,
  width,
  emptyChar = '░',
}: IMeterBar) {
  const limit = Math.max(1, total);
  const barWidth = Math.max(1, Math.floor(width));
  const counts = segments.map((segment) => {
    const value = Number.isFinite(segment.value) ? Math.max(0, segment.value) : 0;
    return Math.max(0, Math.min(barWidth, Math.round((value / limit) * barWidth)));
  });

  // Trim from the last segment first so higher-priority segments stay intact.
  let overflow = Math.max(0, counts.reduce((sum, count) => sum + count, 0) - barWidth);
  for (let i = counts.length - 1; i >= 0 && overflow > 0; i--) {
    const cut = Math.min(counts[i], overflow);
    counts[i] -= cut;
    overflow -= cut;
  }

  const used = counts.reduce((sum, count) => sum + count, 0);
  const free = Math.max(0, barWidth - used);

  return (
    <Text>
      {segments.map((segment, index) => {
        const count = counts[index];
        if (count <= 0) return null;
        return (
          <Text key={`segment-${index}`} color={segment.color} dimColor={!segment.color}>
            {(segment.char ?? '█').repeat(count)}
          </Text>
        );
      })}
      {free > 0 && <Text dimColor>{emptyChar.repeat(free)}</Text>}
    </Text>
  );
}
