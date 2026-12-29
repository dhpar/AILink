import { Box, Text, useWindowSize } from 'ink';
import type { ContextUsageSnapshot, ThinkMode } from '../core/types.js';

interface IContextBar {
  usage: ContextUsageSnapshot;
  thinkMode?: ThinkMode;
  lastThink?: boolean;
  /** Width of the bar in terminal columns; derived from the sidebar width when omitted. */
  barWidth?: number;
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
  barWidth,
}: IContextBar) {
  const { columns } = useWindowSize();
  // Conservative inner width of the 25% sidebar (inset + box border + padding).
  const contentWidth = Math.max(8, Math.floor(columns * 0.35) - 6);
  const compact = contentWidth < 17;
  const width = Math.max(4, Math.min(barWidth ?? contentWidth - 1, 22));
  const limit = Math.max(1, usage.limit);
  const toChars = (tokens: number) =>
    Math.max(0, Math.min(width, Math.round((Math.max(0, tokens) / limit) * width)));

  let promptChars = toChars(usage.lastPromptTokens);
  let completionChars = toChars(usage.lastCompletionTokens);
  let reserveChars = toChars(usage.outputReserve);

  // Keep the total within width, preserving prompt > completion > reserve priority.
  const overflow = Math.max(0, promptChars + completionChars + reserveChars - width);
  reserveChars = Math.max(0, reserveChars - overflow);
  const remaining = Math.max(0, width - promptChars - completionChars - reserveChars);
  completionChars = Math.min(completionChars, remaining);
  promptChars = Math.min(promptChars, Math.max(0, width - completionChars - reserveChars));
  const freeChars = Math.max(0, width - promptChars - completionChars - reserveChars);

  const color = usage.percentUsed >= 90 ? 'red' : usage.percentUsed >= 75 ? 'yellow' : 'green';
  const framingTokens = Math.max(0, usage.limit - usage.inputBudget - usage.outputReserve);
  const isTrimmed = usage.droppedMessages > 0 || usage.truncatedMessages > 0;

  return (
    <Box flexDirection="column" width={contentWidth} padding={1}>
      <Text bold color={color}>CONTEXT {usage.percentUsed}%</Text>
      <Text>
        <Text color="green">{'█'.repeat(promptChars)}</Text>
        <Text color="cyan">{'▓'.repeat(completionChars)}</Text>
        <Text color="yellow">{'▒'.repeat(reserveChars)}</Text>
        <Text dimColor>{'░'.repeat(freeChars)}</Text>
      </Text>
      <Box flexDirection='column'>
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
      </Box>
      <Text dimColor>Prompt {usage.inputBudget}</Text>
      <Text dimColor>Reserved {usage.outputReserve}</Text>
      {compact ? (
        <>
          <Text dimColor>frame {framingTokens}</Text>
          <Text dimColor>Limit {usage.limit}</Text>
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
      {isTrimmed && (
        <Text color="yellow">
          trim {usage.droppedMessages}/{usage.truncatedMessages}
        </Text>
      )}
    </Box>
  );
}
