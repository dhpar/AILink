import { Box, Text, useWindowSize } from "ink";
import ContextBar from "../ContextBar.js";
import MessageRow from "../MessageRow.js";
import UserInput from "../UserInput.js";
import { IModel } from '../../CustomHooks/useModel.js';

export default function Main({ model }: { model: IModel }) {
    const {
        input, isLoading, error, messages, lastThinking, usage, thinkMode, lastThink,
        attempt, retriesUsed, maxRetries, inputTokens, inputChars, inputTokenLimit,
        inputCharLimit, replyTokenLimit, replyCharLimit, messageMetrics,
    } = model;
    const { columns, rows } = useWindowSize();

    return (
        <Box flexDirection="row" width="100%" paddingX={1}>
            <Box flexDirection="column" width="75%" paddingRight={1}>
                {messages.map((message, index) => {
                    const isLast = index === messages.length - 1;
                    const metrics = messageMetrics?.[index];
                    const isUser = message.role === 'user';
                    return (
                        <Box key={`chat-${index}`} width="100%">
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

                {error && (
                    <Box borderStyle="single" borderColor="red" paddingX={1} marginBottom={1}>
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

            <Box flexDirection="column" width="25%" paddingLeft={1}>
                {usage && (
                    <ContextBar
                        usage={usage}
                        thinkMode={thinkMode}
                        lastThink={lastThink}
                        retriesUsed={retriesUsed}
                        maxRetries={maxRetries}
                    />
                )}
            </Box>
        </Box>
    );
}
