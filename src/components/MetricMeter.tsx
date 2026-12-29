import { Box, Text } from 'ink';
import MeterBar from './MeterBar.js';

interface IMetricMeter {
  value: number;
  limit: number;
  /** Short unit label shown after the fraction (e.g. `tok`, `chars`). */
  label: string;
  /** Prefix before the value, e.g. `~` for estimates. */
  prefix?: string;
  /** Base color below warning thresholds. */
  color?: string;
  width?: number;
}

/**
 * Single meter row: block bar + `prefix value/limit label`. Turns yellow from
 * 75% and red at 90% or when over the limit.
 */
export default function MetricMeter({
  value,
  limit,
  label,
  prefix = '',
  color = 'green',
  width = 12,
}: IMetricMeter) {
  const ratio = limit > 0 ? value / limit : 0;
  const over = limit > 0 && value > limit;
  const meterColor = over || ratio >= 0.9 ? 'red' : ratio >= 0.75 ? 'yellow' : color;

  return (
    <Box flexDirection="row">
      <MeterBar
        width={width}
        total={Math.max(1, limit)}
        segments={[{ value, color: meterColor }]}
      />
      <Text color={over ? 'red' : undefined} dimColor={!over}>
        {' '}{prefix}{value}/{limit} {label}
      </Text>
    </Box>
  );
}
