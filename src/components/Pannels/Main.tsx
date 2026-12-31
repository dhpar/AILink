import { Box, Text, useWindowSize } from "ink";
import ChatViewport from "../ChatViewport.js";
import MessageRow from "../MessageRow.js";
import UserInput from "../UserInput.js";
import { IModel } from '../../CustomHooks/useModel.js';

/** Chat column: scrolling history, error banner, and pinned input box. */
export default function Main({ model }: { model: IModel }) {
    const {
        input, isLoading, error, messages, lastThinking,
        attempt, retriesUsed, maxRetries,
        inputTokens, inputChars, inputTokenLimit,
        inputCharLimit, replyTokenLimit, replyCharLimit, messageMetrics,
    } = model;
    const { columns, rows } = useWindowSize();

    return (
        <Box
            flexDirection="column"
            width="100%"
            flexGrow={1}
            flexShrink={1}
            minHeight={0}
            overflow="hidden"
        >
            <ChatViewport followKey={messages.length}>
                {messages.map((message, index) => {
                    const isLast = index === messages.length - 1;
                    const metrics = messageMetrics?.[index];
                    const isUser = message.role === 'user';
                    return (
                        <Box key={`chat-${index}`} width="100%" flexShrink={0}>
                            <MessageRow
                                message={message}
                                isLast={isLast}
                                isLoading={isLoading && isLast}
                                isComplete={!isLoading || !isLast}
                                lastThinking={lastThinking}
                                attempt={isLast ? attempt : undefined}
                                retriesUsed={isLast ? retriesUsed : undefined}
                                maxRetries={isLast ? maxRetries : undefined}
                                tokenCount={metrics?.tokens}
                                tokenLimit={isUser ? inputTokenLimit : replyTokenLimit}
                                charCount={metrics?.chars}
                                charLimit={isUser ? inputCharLimit : replyCharLimit}
                                rows={rows}
                                columns={columns}
                            />
                        </Box>
                    );
                })}
            </ChatViewport>

            {error && (
                <Box
                    borderStyle="single"
                    borderColor="red"
                    paddingX={1}
                    marginBottom={1}
                    flexShrink={0}
                >
                    <Text color="red">Error: {error}</Text>
                </Box>
            )}

            {!isLoading &&
                <UserInput
                    input={input}
                    isActive={true}
                    tokenCount={inputTokens}
                    tokenLimit={inputTokenLimit}
                    charCount={inputChars}
                    charLimit={inputCharLimit}
                />
            }
        </Box>
    );
}
