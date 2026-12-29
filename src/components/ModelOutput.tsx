import { Box, Text, useWindowSize } from "ink";
import Reader from "./Reader.js";
import { useEffect, useState } from "react";
import Side from "./Pannels/Side.js";
import type { Message } from "ollama";
import COLORS from '../Styles/colors.ts';

interface IModelOutput {
    message: Message;
    isLoading?: boolean;
    isLastMessage?: boolean;
    rows: number;
    error?: string;
}

export default function ModelOutput({
    message,
    isLoading = false,
    isLastMessage = true,
    rows = 2,
    error
}: IModelOutput) {
    const { columns } = useWindowSize();
    const readerMaxHeight = Math.max(1, rows - 10);
    const readerWidth = Math.max(1, Math.min(85, Math.floor(columns * 0.75) - 8));
    const ellipsisFrames = ['.', '..', '...'];
    const [currentFrame, setCurrentFrame] = useState('');
    const { secondary, secondaryLight, accent, accentDarkest } = COLORS;
    useEffect(() => {
        if (!isLoading || !isLastMessage) {
            setCurrentFrame('');
            return;
        }

        let frame = 0;
        setCurrentFrame(ellipsisFrames[frame]);

        const interval = setInterval(() => {
            frame = (frame + 1) % ellipsisFrames.length;
            setCurrentFrame(ellipsisFrames[frame]);
        }, 400);

        return () => clearInterval(interval);
    }, [isLoading, isLastMessage]);

    const source = error
        ? error
        : isLoading && isLastMessage
            ? `Loading${currentFrame}`
            : message.content;

    return (
        <Box 
            flexDirection="row" 
            width={"100%"}
        >
            <Box
                flexDirection="column"
                borderStyle={error ? "single" : undefined}
                borderColor={error ? accent : undefined}
                paddingX={2}
                paddingY={1}
                marginBottom={2}
                flexGrow={1}
                backgroundColor={error? undefined : secondaryLight}
            >
                <Box paddingBottom={1}>
                    <Text bold color={error? accent : secondaryLight} dimColor>
                        Assistant
                    </Text>
                </Box>
                <Reader
                    source={source}
                    maxHeight={readerMaxHeight}
                    width={readerWidth}
                />
            </Box>
            <Box
                borderStyle="single"
                borderColor={accent}
                paddingX={1}
                paddingY={1}
                marginBottom={2}
                flexDirection="column"
                width="35%"
                backgroundColor={error? undefined : secondaryLight}
            >
                <Side message={message} />
            </Box>
        </Box>
    );
}