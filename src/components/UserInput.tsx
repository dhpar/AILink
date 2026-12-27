import { Box, Text, useInput, type DOMElement } from "ink";
import { useState } from "react";

interface IUserInput {
  input: string;
  isLoading?: boolean;
  isActive?: Boolean;
}

export default function UserInput({ 
  input = "", 
  isLoading = false, 
  isActive = true 
}: IUserInput) {
  const [value, setValue] = useState(input);
  const [cursor, setCursor] = useState(0);
  const before = value.slice(0, cursor);
  const atCursor = value[cursor] ?? ' ';
  const after = value.slice(cursor + 1);

  useInput((input, key) => {
    
    if (key.leftArrow) {
      setCursor((prev) => Math.max(0, prev - 1));
    } else if (key.rightArrow) {
      setCursor((prev) => Math.min(value.length, prev + 1));
    } else if (key.backspace || key.delete) {
      if (cursor > 0) {
        setValue((prev) => prev.slice(0, cursor - 1) + prev.slice(cursor));
        setCursor((prev) => prev - 1);
      }
    } else if (!key.ctrl && !key.meta && input) {
      setValue((prev) => prev.slice(0, cursor) + input + prev.slice(cursor));
      setCursor((prev) => prev + input.length);
    }
  });

  return (
    <Box
      flexDirection="column"
      // alignItems="center"
      borderStyle= "single"
      borderLeft = {true}
      borderTop = {true}
      borderRight = {true}
      borderBottom = {true}
      borderColor="green"
      padding={1}
      marginBottom={2}
      width={'100%'}
    >
        <Box 
          paddingBottom={1} 
          flexDirection="column"
        >
          <Text bold color="green" wrap="wrap" dimColor>
            You
          </Text>
          <Text>
            {isActive && before}
            <Text inverse>
              {isActive? atCursor: input}
            </Text>
            {isActive && after}
          </Text> 
      </Box>
    </Box>
  );
}