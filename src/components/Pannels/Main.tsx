import { 
    Box, 
    CursorPosition, 
    DOMElement, 
    measureElement, 
    Text,
    useCursor,
    useWindowSize
} from "ink";
import { useState, useRef, useEffect } from "react";
import stringWidth from "string-width";
import ModelOutput from "../ModelOutput.js";
import UserInput from "../UserInput.js";
import { IModel } from '../../CustomHooks/useModel.js';

export default function Main({model}:{model: IModel}){
    const {input, isLoading, error, messages} = model;
    const [inputOrigin, setInputOrigin] = useState<CursorPosition>();
    const inputRef = useRef<DOMElement | null>(null);
    const { setCursorPosition } = useCursor();
    const { columns, rows } = useWindowSize();
    const inputWidth = stringWidth(input);
    const availableInputWidth = Math.max(1, columns - 1 - (inputOrigin?.x ?? 0));
    const wrappedRows = inputWidth === 0
        ? 0
        : Math.floor((inputWidth - 1) / availableInputWidth);

    const inputCursorPosition = !isLoading && inputOrigin
        ? {
            x: inputOrigin.x + inputWidth - wrappedRows * availableInputWidth,
            y: inputOrigin.y + wrappedRows,
        }
        : undefined;
    setCursorPosition(inputCursorPosition);

    useEffect(() => {
        if (isLoading || !inputRef.current) {
            setInputOrigin(undefined);
            return;
        }

        const { x, y } = measureElement(inputRef.current);
        setInputOrigin({ x, y });
    }, [columns, isLoading, input]);

	return (
        <Box 
            flexDirection="column" 
            padding={1}
            width={"75%"}
        >            
            {messages.map((message, index) => (
                <Box key={`chat-${index}`} width="100%">{   
                    message.role === 'user' ? 
                        <UserInput 
                            key={`ModelOutput-${index}`} 
                            input={message.content} 
                            isActive={index === messages.length - 1}/> 
                        : 
                        <ModelOutput 
                            key={`ModelOutput-${index}`} 
                            isLoading={isLoading} 
                            isLastMessage={index === messages.length - 1} 
                            response={ message.content } 
                            rows={rows} 
                        />
                    }
                </Box>
            ))}

            {!isLoading && <UserInput input={input} />}
        </Box>
	);
}
