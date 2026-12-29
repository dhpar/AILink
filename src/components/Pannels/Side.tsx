import { Box, Text, useWindowSize } from "ink";
import Reader from "../Reader.js";
import type { Message } from "ollama";

interface ISide {
  message: Message;
  thinking?: string;
  isComplete?: boolean;
  readerWidth?: number;
}

export default function Side({
  message,
  isComplete = false,
  readerWidth,
}: ISide) {
  const { columns, rows } = useWindowSize();
  const readerMaxHeight = isComplete ? 10_000 : Math.max(1, rows - 10);
  const width = readerWidth ?? Math.max(1, Math.floor(columns * 0.75 * 0.25) - 6);
  const toolCalls = message.tool_calls ?? [];
  const thoughtText = message.thinking ?? '';

  return (
    <>
      <Box paddingBottom={1}>
        <Text bold color='yellow' dimColor>
          Though process
        </Text>
      </Box>
      <Reader
        source={thoughtText}
        maxHeight={readerMaxHeight}
        width={width}
      />
      {toolCalls.map((toolCall, index) => (
        <Text key={`tool-${index}`} color="magenta">
          Calling tool: {toolCall.function?.name ?? 'unknown'}
        </Text>
      ))}
    </>
  );
}
