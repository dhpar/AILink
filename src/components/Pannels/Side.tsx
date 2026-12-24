import { 
    Box, 
    Text, 
	useWindowSize
} from "ink";

import Reader from "../Reader.js";
import { Message } from "ollama";
interface ISide {
	message:Message
}

export default function Side({message}: ISide) {
	const { columns, rows } = useWindowSize();
    const readerMaxHeight = Math.max(1, rows - 10);
    const readerWidth = Math.max(1, Math.min(85, Math.floor(columns * 0.75) - 8));
	
	return (
		<Box 
			borderStyle="single" 
			borderColor="yellow"
			marginTop={1} 
			padding={1} 
			width={"25%"}
		>	
			<Reader
                source={
                    message.thinking? message.thinking : ''
                }
                maxHeight={readerMaxHeight}
                width={readerWidth}
            />
			{/* <Text>{response.messages.map((message) => message.thinking)}</Text> */}
			<Text>
				{message.tool_calls?.map((tool_call) => `Calling tool: ${tool_call}`)}
			</Text>
		</Box>
	);
}
