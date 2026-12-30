import { Box } from 'ink';
import type { Message } from 'ollama';
import ModelOutput from './ModelOutput.js';
import UserInput from './UserInput.js';

interface IMessageRow {
  message: Message;
  isLast?: boolean;
  isLoading?: boolean;
  lastThinking?: string;
  isComplete?: boolean;
  attempt?: number;
  retriesUsed?: number;
  maxRetries?: number;
  /** Estimated tokens for this message (prompt or response). */
  tokenCount?: number;
  /** Token budget for this message type. */
  tokenLimit?: number;
  /** Exact character count for this message. */
  charCount?: number;
  /** Character limit equivalent to the message token budget. */
  charLimit?: number;
  rows: number;
  columns: number;
}

export default function MessageRow({
  message,
  isLast = false,
  isLoading = false,
  lastThinking,
  isComplete = !isLoading,
  attempt,
  retriesUsed,
  maxRetries,
  tokenCount,
  tokenLimit,
  charCount,
  charLimit,
  rows,
  columns,
}: IMessageRow) {
  if (message.role === 'user') {
    return (
      <UserInput
        input={message.content}
        isActive={false}
        tokenCount={tokenCount}
        tokenLimit={tokenLimit}
        charCount={charCount}
        charLimit={charLimit}
        isLast={isLast}
      />
    );
  }

  return (
    <ModelOutput
      message={message}
      isLoading={isLoading}
      isLastMessage={isLast}
      thinking={isLast ? lastThinking : undefined}
      attempt={attempt}
      retriesUsed={retriesUsed}
      maxRetries={maxRetries}
      tokenCount={tokenCount}
      tokenLimit={tokenLimit}
      charCount={charCount}
      charLimit={charLimit}
      rows={rows}
      columns={columns}
      isComplete={isComplete}
    />
  );
}
