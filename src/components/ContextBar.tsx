import { Box, Text, useWindowSize } from 'ink';
import type { ContextUsageSnapshot, ThinkMode } from '../core/types.js';

interface IContextBar {
  usage: ContextUsageSnapshot;
  thinkMode?: ThinkMode;
  lastThink?: boolean;
  /** Width of the bar in terminal columns; derived from window size when omitted. */
  barWidth?: number;
}

/**
 * Game-style "vitality bar" for the model context window.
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
  // Main renders at 75% width, minus the box borders and horizontal padding.
  const innerWidth = Math.max(30, Math.floor(columns * 0.75) - 4);
  const width = Math.max(6, Math.min(barWidth ?? innerWidth - 14, 28));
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
    <Box flexDirection="column" borderStyle="single" borderColor={color} paddingX={1} marginBottom={1}>
      <Box>
        <Text bold color={color}>CONTEXT </Text>
        <Text color="green">{'█'.repeat(promptChars)}</Text>
        <Text color="cyan">{'▓'.repeat(completionChars)}</Text>
        <Text color="yellow">{'▒'.repeat(reserveChars)}</Text>
        <Text dimColor>{'░'.repeat(freeChars)}</Text>
        <Text bold color={color}> {usage.percentUsed}%</Text>
      </Box>
      <Text>
        <Text color="green">█</Text><Text dimColor> prompt · </Text>
        <Text color="cyan">▓</Text><Text dimColor> reply · </Text>
        <Text color="yellow">▒</Text><Text dimColor> reserved · </Text>
        <Text dimColor>░ free</Text>
      </Text>
      <Text dimColor>
        history {usage.inputBudget} + reply {usage.outputReserve} + frame {framingTokens} = cap {usage.limit}
      </Text>
      <Text dimColor>
        last turn: prompt {usage.lastPromptTokens} + reply {usage.lastCompletionTokens}
        {' = '}{usage.lastPromptTokens + usage.lastCompletionTokens} ({usage.percentUsed}%)
      </Text>
      {thinkMode && (
        <Text dimColor>
          think {thinkMode}{lastThink !== undefined && ` (${lastThink ? 'on' : 'off'})`}
          {' · '}est {usage.charsPerToken.toFixed(1)} chars/tok
          {usage.calibrationSamples > 0 && ` (${usage.calibrationSamples} calibrated)`}
        </Text>
      )}
      {isTrimmed && (
        <Text color="yellow">
          trimmed: {usage.droppedMessages} dropped, {usage.truncatedMessages} truncated
        </Text>
      )}
    </Box>
  );
}
