import ollama, { type Message } from 'ollama';
import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Text,
  measureElement,
  render,
  useApp,
  useCursor,
  useInput,
  useWindowSize,
  type CursorPosition,
  type DOMElement,
} from 'ink';
import stringWidth from 'string-width';
import UserInput from './components/UserInput.js';
import ModelOutput from './components/ModelOutput.js';

const MODEL = 'gemma4:e2b-it-qat';

function Chat() {
  const { exit } = useApp();
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inputOrigin, setInputOrigin] = useState<CursorPosition>();
  const [input, setInput] = useState('');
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

  useInput((characters, key) => {
    if (key.ctrl && characters === 'c') {
      exit();
      return;
    }

    if (isLoading) return;

    if (key.return) {
      const prompt = input.trim();
      if (!prompt) return;
      if (prompt.toLowerCase() === ':q') {
        exit();
        return;
      }

      void submit(prompt);
      return;
    }

    if (key.backspace) {
      setInput((current) => current.slice(0, -1));
      return;
    }

    if (!key.escape && !key.upArrow && !key.downArrow &&
        !key.leftArrow && !key.rightArrow && !key.tab) {
      setInput((current) => current + characters);
    }
  }, { isActive: true });

  async function submit(prompt: string) {
    setInput('');
    setError(null);
    setIsLoading(true);

    const nextMessages: Message[] = [
      ...messages,
      { role: 'user', content: prompt },
    ];
    // Add an empty assistant message up front so streamed chunks can fill it in.
    setMessages([...nextMessages, { role: 'assistant', content: '' }]);

    try {
      const stream = await ollama.chat({
        model: MODEL,
        messages: nextMessages,
        stream: true,
        think: true,
      });

      let content = '';
      for await (const part of stream) {
        content += part.message?.content ?? '';
        setMessages([
          ...nextMessages,
          { role: 'assistant', content },
        ]);
      }
    } catch (caughtError) {
      const message = caughtError instanceof Error
        ? caughtError.message
        : 'Unknown error';
      setError(message);
      // Replace the placeholder assistant message with the error.
      setMessages([
        ...nextMessages,
        { role: 'assistant', content: `Error: ${message}` },
      ]);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <Box flexDirection="column" padding={1}>
      <Box 
        borderColor={'blueBright'} 
        borderStyle='double' 
        flexDirection='column' 
        marginBottom={2} 
        padding={1}
      >
        <Text color="cyan" >AILink</Text>
        <Box 
          flexDirection='row' 
          justifyContent='space-between'
        >
          <Text>Exit</Text>
          <Text>On terminal `:q` or press (Ctrl+C)</Text>
        </Box>
      </Box>

      {messages.map((message, index) => (
        message.role === 'user' ? (
          <UserInput key={index} input={message.content} isActive={index === messages.length - 1}/>
        ) : (
          <ModelOutput 
            index={index} 
            isLoading={isLoading} 
            isLastMessage={index === messages.length - 1} 
            response={ message.content } 
            rows={rows} 
          />
        )
      ))}

      {error && (
        <Box marginTop={1}>
          <Text color="red">{error}</Text>
        </Box>
      )}

      {!isLoading && <UserInput input={input} />}
    </Box>
  );
}

render(<Chat />, {alternateScreen: true,});
