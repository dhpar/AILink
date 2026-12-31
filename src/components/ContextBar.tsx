import { Box, Text, useWindowSize } from 'ink';
import type { ContextUsageSnapshot, ThinkMode } from '../core/types.js';
import MeterBar from './MeterBar.js';

interface IContextBar {
  usage: ContextUsageSnapshot;
  thinkMode?: ThinkMode;
  lastThink?: boolean;
  /** Guardrail retries used on the current/last turn. */
  retriesUsed?: number;
  /** Maximum guardrail retries allowed per turn. */
  maxRetries?: number;
  /** Width of the bar in terminal columns; derived from the sidebar width when omitted. */
  barWidth?: number;
  /** Render the border itself (false when nested inside a full-height sidebar). */
  bordered?: boolean;
}

/**
 * Game-style "vitality bar" for the model context window, displayed in the
 * right-hand sidebar beside the chat.
 *
 * Segments of `usage.limit`:
 *   █ last prompt tokens (actual, from Ollama)
 *   ▓ last reply tokens (including thinking)
 *   ▒ output reserve for the next reply (num_predict)
 *   ░ remaining free capacity
 */
export default function ContextBar({
  usage,
  thinkMode,
  lastThink,
  retriesUsed = 0,
  maxRetries,
  barWidth,
  bordered = true,
}: IContextBar) {
  const { columns } = useWindowSize();
  // Conservative inner width of the 25% sidebar (inset + box border + padding).
  const contentWidth = Math.max(8, Math.floor(columns * 0.25) - 6);
  const width = Math.max(4, Math.min(barWidth ?? contentWidth - 1, 22));
  const compact = width < 17;
  const limit = Math.max(1, usage.limit);
  const color = usage.percentUsed >= 90 ? 'red' : usage.percentUsed >= 75 ? 'yellow' : 'green';
  const framingTokens = Math.max(0, usage.limit - usage.inputBudget - usage.outputReserve);
  const isTrimmed = usage.droppedMessages > 0 || usage.truncatedMessages > 0;

  return (
    <Box
      flexDirection="column"
      borderStyle={bordered ? 'single' : undefined}
      borderColor={color}
      paddingX={bordered ? 1 : 0}
      flexShrink={0}
    >
      <Text bold color={color}>CONTEXT {usage.percentUsed}%</Text>
      <MeterBar
        width={width}
        total={limit}
        segments={[
          { value: usage.lastPromptTokens, color: 'green' },
          { value: usage.lastCompletionTokens, color: 'cyan', char: '▓' },
          { value: usage.outputReserve, color: 'yellow', char: '▒' },
        ]}
      />
      {compact ? (
        <>
          <Text><Text color="green">█</Text><Text dimColor> prompt</Text></Text>
          <Text><Text color="cyan">▓</Text><Text dimColor> reply</Text></Text>
          <Text><Text color="yellow">▒</Text><Text dimColor> reserve</Text></Text>
          <Text dimColor>░ free</Text>
        </>
      ) : (
        <>
          <Text>
            <Text color="green">█</Text><Text dimColor> prompt </Text>
            <Text color="cyan">▓</Text><Text dimColor> reply</Text>
          </Text>
          <Text>
            <Text color="yellow">▒</Text><Text dimColor> reserve </Text>
            <Text dimColor>░ free</Text>
          </Text>
        </>
      )}
      <Text dimColor>hist {usage.inputBudget}</Text>
      <Text dimColor>rep {usage.outputReserve}</Text>
      {compact ? (
        <>
          <Text dimColor>frame {framingTokens}</Text>
          <Text dimColor>cap {usage.limit}</Text>
        </>
      ) : (
        <Text dimColor>frame {framingTokens} = {usage.limit}</Text>
      )}
      <Text dimColor>
        last {usage.lastPromptTokens}+{usage.lastCompletionTokens}
        {!compact && ` = ${usage.lastPromptTokens + usage.lastCompletionTokens}`}
      </Text>
      {thinkMode && (
        compact ? (
          <>
            <Text dimColor>think {thinkMode}</Text>
            {lastThink !== undefined && <Text dimColor>({lastThink ? 'on' : 'off'})</Text>}
            <Text dimColor>est {usage.charsPerToken.toFixed(1)} c/t</Text>
            {usage.calibrationSamples > 0 && <Text dimColor>({usage.calibrationSamples} cal)</Text>}
          </>
        ) : (
          <>
            <Text dimColor>
              think {thinkMode}{lastThink !== undefined && ` (${lastThink ? 'on' : 'off'})`}
            </Text>
            <Text dimColor>
              est {usage.charsPerToken.toFixed(1)} c/t
              {usage.calibrationSamples > 0 && ` (${usage.calibrationSamples} cal)`}
            </Text>
          </>
        )
      )}
      {maxRetries !== undefined && maxRetries > 0 && (
        <>
          <Text color={retriesUsed > 0 ? 'yellow' : undefined} dimColor={retriesUsed === 0}>
            retry {retriesUsed}/{maxRetries}
          </Text>
          <MeterBar
            width={width}
            total={maxRetries}
            segments={[{ value: retriesUsed, color: 'yellow' }]}
          />
        </>
      )}
      {isTrimmed && (
        <Text color="yellow">
          trim {usage.droppedMessages}/{usage.truncatedMessages}
        </Text>
      )}
    </Box>
  );
}
