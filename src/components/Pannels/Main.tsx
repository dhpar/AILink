import { Box, Static, Text, useWindowSize } from "ink";
import type { Message } from "ollama";
import ContextBar from "../ContextBar.js";
import ModelOutput from "../ModelOutput.js";
import UserInput from "../UserInput.js";
import { IModel } from '../../CustomHooks/useModel.js';

export default function Main({ model }: { model: IModel }) {
    const { input, isLoading, error, messages, lastThinking, usage, thinkMode, lastThink } = model;
    const { columns, rows } = useWindowSize();

    // Completed turns are printed once via <Static>, so terminal scrollback
    // shows a clean history instead of repeatedly redrawn input panels.
    const completedEnd = isLoading ? Math.max(0, messages.length - 2) : messages.length;
    const completed = messages.slice(0, completedEnd).map((message, index) => ({ message, index }));
    const live = messages.slice(completedEnd).map((message, offset) => ({
        message,
        index: completedEnd + offset,
    }));

    const renderMessage = (message: Message, index: number, isLive: boolean) => {
        const isLast = index === messages.length - 1;
        if (message.role === 'user') {
            return <UserInput input={message.content} isActive={false} />;
        }
        return (
            <ModelOutput
                message={message}
                isLoading={isLive && isLoading}
                isLastMessage={isLast}
                thinking={isLast ? lastThinking : undefined}
                rows={rows}
                columns={columns}
                isComplete={!isLive}
            />
        );
    };

    return (
        <Box
            flexDirection="column"
            padding={1}
            width="75%"
        >
            <Static items={completed}>
                {({ message, index }) => (
                    <Box key={`chat-${index}`} width="100%">
                        {renderMessage(message, index, false)}
                    </Box>
                )}
            </Static>

            {live.map(({ message, index }) => (
                <Box key={`live-${index}`} width="100%">
                    {renderMessage(message, index, true)}
                </Box>
            ))}

            {error && (
                <Box borderStyle="single" borderColor="red" paddingX={1} marginBottom={1}>
                    <Text color="red">Error: {error}</Text>
                </Box>
            )}

            {usage && (
                <ContextBar
                    usage={usage}
                    thinkMode={thinkMode}
                    lastThink={lastThink}
                />
            )}

            {!isLoading && <UserInput input={input} isActive={true} />}
        </Box>
    );
}
