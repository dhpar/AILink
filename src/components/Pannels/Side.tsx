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
  thinking,
  isComplete = false,
  readerWidth,
}: ISide) {
  const { columns, rows } = useWindowSize();
  const readerMaxHeight = isComplete ? 10_000 : Math.max(1, rows - 10);
  const width = readerWidth ?? Math.max(1, Math.floor(columns * 0.75 * 0.25) - 6);
  const toolCalls = message.tool_calls ?? [];
  const thoughtText = thinking ?? message.thinking ?? '';

  return (
    <Box
        width="25%"
        flexDirection="column"
        flexShrink={0}
    >
      {thinking? <Box
        borderStyle="single"
        borderColor="yellow"
        paddingX={1}
        paddingY={1}
        marginBottom={0.5}
        flexDirection="column"
        flexShrink={0}
      >
        <Box paddingBottom={1} flexShrink={0}>
          <Text bold color='yellow' dimColor>
            Thinking
          </Text>
        </Box>
        <Reader
          source={thoughtText}
          maxHeight={readerMaxHeight}
          width={width}
        />
      </Box> : ''}
      {toolCalls.length > 0 && <Box
        borderStyle="single"
        borderColor="yellow"
        paddingX={1}
        paddingY={1}
        flexDirection="column"
        flexShrink={0}
      >
        <Text bold color='yellow' dimColor>
          Called tools:
        </Text>
        {toolCalls.map((toolCall, index) => (
          <Text key={`tool-${index}`} color="magenta">
            {toolCall.function?.name ?? 'unknown'}
          </Text>
        ))}
      </Box>}
    </Box>
  );
}
