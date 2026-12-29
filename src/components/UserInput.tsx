import { Box, Text } from 'ink';
import MetricMeter from './MetricMeter.js';

interface IUserInput {
  input: string;
  isLoading?: boolean;
  isActive?: boolean;
  /** Estimated token count for the prompt (live for active, estimated for history). */
  tokenCount?: number;
  /** Token budget available for the prompt. */
  tokenLimit?: number;
  /** Character count for the prompt. */
  charCount?: number;
  /** Character limit equivalent to the prompt token budget. */
  charLimit?: number;
}

/** Presentational box for both history entries and the live input. */
export default function UserInput({
  input = '',
  isActive = false,
  tokenCount,
  tokenLimit,
  charCount,
  charLimit,
}: IUserInput) {
  const tokenRatio =
    tokenCount !== undefined && tokenLimit !== undefined && tokenLimit > 0
      ? tokenCount / tokenLimit
      : 0;
  const charRatio =
    charCount !== undefined && charLimit !== undefined && charLimit > 0
      ? charCount / charLimit
      : 0;
  const overBudget =
    (tokenCount !== undefined && tokenLimit !== undefined && tokenLimit > 0 && tokenCount > tokenLimit) ||
    (charCount !== undefined && charLimit !== undefined && charLimit > 0 && charCount > charLimit);
  const critical = overBudget || tokenRatio >= 0.9 || charRatio >= 0.9;
  const nearLimit = critical || tokenRatio >= 0.75 || charRatio >= 0.75;
  const borderColor = isActive
    ? critical ? 'red' : nearLimit ? 'yellow' : 'green'
    : 'green';

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderLeft={true}
      borderTop={true}
      borderRight={true}
      borderBottom={true}
      borderColor={borderColor}
      padding={1}
      marginBottom={2}
      width="100%"
    >
      <Box paddingBottom={1} flexDirection="column">
        <Text bold color={borderColor} wrap="wrap" dimColor>
          You
        </Text>
        {tokenCount !== undefined && tokenLimit !== undefined && (
          <MetricMeter
            value={tokenCount}
            limit={tokenLimit}
            label="tok"
            prefix="~"
            color="green"
          />
        )}
        {charCount !== undefined && charLimit !== undefined && (
          <MetricMeter
            value={charCount}
            limit={charLimit}
            label="chars"
            color="cyan"
          />
        )}
      </Box>
      <Text>
        {isActive ? (
          <>
            {input}
            <Text inverse> </Text>
          </>
        ) : input}
      </Text>
    </Box>
  );
}
