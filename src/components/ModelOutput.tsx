import { Box, Text, useWindowSize } from "ink";
import Reader from "./Reader.js";
import Side from "./Pannels/Side.js";
import MetricMeter from "./MetricMeter.js";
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
  /** 1-based model attempt for the current/last turn. */
  attempt?: number;
  /** Guardrail retries used for the current/last turn. */
  retriesUsed?: number;
  /** Maximum retries allowed for the current/last turn. */
  maxRetries?: number;
  /** Estimated tokens used by this response. */
  tokenCount?: number;
  /** Output token budget for responses. */
  tokenLimit?: number;
  /** Exact character count of this response. */
  charCount?: number;
  /** Character limit equivalent to the output token budget. */
  charLimit?: number;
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
  attempt,
  retriesUsed = 0,
  maxRetries,
  tokenCount,
  tokenLimit,
  charCount,
  charLimit,
  isComplete = false,
}: IModelOutput) {
  const { columns: windowColumns } = useWindowSize();
  const columns = columnsProp ?? windowColumns;
  const readerMaxHeight = isComplete
    ? 10_000
    : Math.max(1, rows - 10);
  // Main panel gets ~75% of the 75%-wide Main pane, minus borders/padding and the Side panel.
  const readerWidth = Math.max(1, Math.min(85, Math.floor(columns * 0.75 * 0.75) - 10));
  const loadingLabel = retriesUsed > 0 && maxRetries !== undefined && maxRetries > 0
    ? `Retrying ${retriesUsed}/${maxRetries}`
    : 'Loading';
  const loadingText = useLoadingIndicator(isLoading && isLastMessage, loadingLabel);

  const source = error
    ? error
    : isLoading && isLastMessage
      ? loadingText
      : message.content;

  const showMetrics =
    (message.content?.length ?? 0) > 0 ||
    (tokenCount ?? 0) > 0 ||
    (charCount ?? 0) > 0;

  return (
    <Box flexDirection="row" width="100%" flexShrink={0}>
      <Box
        flexDirection="column"
        borderStyle="single"
        borderColor={error ? 'red' : 'yellow'}
        paddingX={2}
        paddingY={1}
        marginBottom={isLastMessage ? 0 : 2}
        flexGrow={1}
        flexShrink={0}
      >
        <Box paddingBottom={1} flexShrink={0}>
          <Text bold color='yellow' dimColor>
            Assistant
          </Text>
        </Box>
        {showMetrics && ((tokenCount !== undefined && tokenLimit !== undefined) ||
          (charCount !== undefined && charLimit !== undefined)) && (
          <Box flexDirection="column" marginBottom={1} flexShrink={0}>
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
        )}
        <Reader
          source={source}
          maxHeight={readerMaxHeight}
          width={readerWidth}
        />
      </Box>
      {(message.thinking || message.tool_calls) && <Side
        message={message}
        thinking={thinking}
        isComplete={isComplete}
        attempt={attempt}
        retriesUsed={retriesUsed}
        maxRetries={maxRetries}
        readerWidth={Math.max(1, Math.floor(columns * 0.75 * 0.25) - 6)}
      />}
    </Box>
  );
}
