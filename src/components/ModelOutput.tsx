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
        <Box 
            flexDirection="row"
            alignItems="center"
            justifyContent="center"
            borderStyle= "single"
            borderLeft = {true}
            borderTop = {true}
            borderRight = {true}
            borderBottom = {true}
            borderColor={error? 'red' : 'yellow'}
            paddingX={2}
            paddingY={1}
            marginBottom={2}
        >
            <Box 
                flexDirection='column'
                width='65%'
                justifyContent="flex-start"
            >    
                <Reader
                    source={
                        error? error:
                        (isLoading && isLastMessage ? `Loading${currentFrame}` : "# Assistant\n" + message.content)
                    }
                    maxHeight={readerMaxHeight}
                    width={readerWidth}
                />
            </Box>
            <Box 
                flexDirection="column" 
                width={'35%'}
                paddingRight={1}
                maxWidth={85}
            >
                <Side message={message} />
            </Box>
        </Box>
    )
}