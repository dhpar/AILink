import { Box, Text, useWindowSize } from "ink";
import type { Message } from "ollama";
import ContextBar from "../ContextBar.js";
import ModelOutput from "../ModelOutput.js";
import UserInput from "../UserInput.js";
import { IModel } from '../../CustomHooks/useModel.js';

interface IMain {
  model: IModel;
  /** Leading messages already printed once into scrollback by <Static>. */
  completedEnd?: number;
}

export default function Main({ model, completedEnd = 0 }: IMain) {
    const { input, isLoading, error, messages, lastThinking, usage, thinkMode, lastThink } = model;
    const { columns, rows } = useWindowSize();
    const live = messages.slice(completedEnd);

    return (
        <Box
            flexDirection="column"
            padding={1}
            width="75%"
        >
            {live.map((message, offset) => {
                const index = completedEnd + offset;
                const isLast = index === messages.length - 1;
                if (message.role === 'user') {
                    return (
                        <Box key={`live-${index}`} width="100%">
                            <UserInput input={message.content} isActive={false} />
                        </Box>
                    );
                }
                return (
                    <Box key={`live-${index}`} width="100%">
                        <ModelOutput
                            message={message}
                            isLoading={isLoading && isLast}
                            isLastMessage={isLast}
                            thinking={isLast ? lastThinking : undefined}
                            rows={rows}
                            columns={columns}
                            isComplete={!isLoading}
                        />
                    </Box>
                );
            })}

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

            {!isLoading &&
                <UserInput input={input} isActive={true} />
            }
        </Box>
    );
}
