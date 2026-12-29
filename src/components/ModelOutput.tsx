import { Box, Text, useWindowSize } from "ink";
import Reader from "./Reader.js";
import Side from "./Pannels/Side.js";
import { useLoadingIndicator } from "../CustomHooks/useLoadingIndicator.js";
import type { Message } from "ollama";

interface IModelOutput {
  message: Message;
  isLoading?: boolean;
  isLastMessage?: boolean;
  rows: number;
  columns?: number;
  thinking?: string;
  error?: string;
  /** Completed messages show their full response instead of a scrolling viewport. */
  isComplete?: boolean;
}

export default function ModelOutput({
  message,
  isLoading = false,
  isLastMessage = true,
  rows = 2,
  columns: columnsProp,
  thinking,
  error,
  isComplete = false,
}: IModelOutput) {
  const { columns: windowColumns } = useWindowSize();
  const columns = columnsProp ?? windowColumns;
  const readerMaxHeight = isComplete
    ? 10_000
    : Math.max(1, rows - 10);
  // Main panel gets ~75% of the 75%-wide Main pane, minus borders/padding and the Side panel.
  const readerWidth = Math.max(1, Math.min(85, Math.floor(columns * 0.75 * 0.75) - 10));
  const loadingText = useLoadingIndicator(isLoading && isLastMessage, 'Loading');

  const source = error
    ? error
    : isLoading && isLastMessage
      ? loadingText
      : message.content;

  return (
    <Box flexDirection="row">
      <Box
        flexDirection="column"
        borderStyle="single"
        borderColor={error ? 'red' : 'yellow'}
        paddingX={2}
        paddingY={1}
        marginBottom={2}
        flexGrow={1}
      >
        <Box paddingBottom={1}>
          <Text bold color='yellow' dimColor>
            Assistant
          </Text>
        </Box>
        <Reader
          source={source}
          maxHeight={readerMaxHeight}
          width={readerWidth}
        />
      </Box>
      <Side
        message={message}
        thinking={thinking}
        isComplete={isComplete}
        readerWidth={Math.max(1, Math.floor(columns * 0.75 * 0.25) - 6)}
      />
    </Box>
  );
}
