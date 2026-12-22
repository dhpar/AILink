import { Box, Text, useWindowSize } from "ink";
import Reader from "./Reader.js";
import { useEffect, useState } from "react";
interface IModelOutput {
    index: number, 
    isLoading: Boolean, 
    isLastMessage: Boolean, 
    response: string,
    rows: number
}

export default function ModelOutput({
    index = 0, 
    isLoading = false, 
    isLastMessage = true, 
    response = '',
    rows = 2
}: IModelOutput) {
    const readerMaxHeight = Math.max(1, rows - 10);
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
        <Box 
            key={index} 
            flexDirection="column"
            alignItems="center"
            borderStyle= "single"
            borderLeft = {true}
            borderTop = {true}
            borderRight = {true}
            borderBottom = {true}
            borderColor={'yellow'}
            paddingX={2}
            paddingY={1}
            marginBottom={2} 
        >
        
            <Box paddingBottom={1} width={85}>
                <Text bold color='yellow' dimColor>
                    Assistant
                </Text>
            </Box>
            <Reader
                source={
                    response || 
                    (isLoading && isLastMessage ? `Loading${currentFrame}` : '')
                }
                maxHeight={readerMaxHeight}
                width={85}
                
            />
        </Box>
    )
}