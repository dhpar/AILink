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
  rows: number;
  columns: number;
}

export default function MessageRow({
  message,
  isLast = false,
  isLoading = false,
  lastThinking,
  isComplete = !isLoading,
  rows,
  columns,
}: IMessageRow) {
  if (message.role === 'user') {
    return <UserInput input={message.content} isActive={false} />;
  }

  return (
    <ModelOutput
      message={message}
      isLoading={isLoading}
      isLastMessage={isLast}
      thinking={isLast ? lastThinking : undefined}
      rows={rows}
      columns={columns}
      isComplete={isComplete}
    />
  );
}
