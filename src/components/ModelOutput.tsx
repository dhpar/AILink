import { Box, Text, useWindowSize } from "ink";
import Reader from "./Reader.js";
import { useEffect, useState } from "react";
import Side from "./Pannels/Side.js";
import { Message } from "ollama";
interface IModelOutput {
    message: Message;
    isLoading?: Boolean;
    isLastMessage?: Boolean; 
    response?: string;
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
    
    return (
        <Box flexDirection="row">
            <Box 
                flexDirection="column"
                alignItems="center"
                borderStyle= "single"
                borderLeft = {true}
                borderTop = {true}
                borderRight = {true}
                borderBottom = {true}
                borderColor={error? 'red' : 'yellow'}
                paddingX={2}
                paddingY={1}
                marginBottom={2}
                width={'100%'} 
            >
            
                <Box paddingBottom={1}>
                    <Text bold color='yellow' dimColor>
                        Assistant
                    </Text>
                </Box>
            
                <Reader
                    source={
                        error? error:
                        (isLoading && isLastMessage ? `Loading${currentFrame}` : message.content)
                    }
                    maxHeight={readerMaxHeight}
                    width={readerWidth}
                />
            </Box>
            <Box flexDirection="column">
                <Side message={message} />
            </Box>
        </Box>
    )
}