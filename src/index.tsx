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
import chalk from 'chalk';
import Markdown from 'ink-markdown';
import stringWidth from 'string-width';
import Reader from './Reader.js';
import withSpinner from './assets/spinner.js';

const MODEL = 'gemma4:e2b-it-qat';

function Chat() {
  const { exit } = useApp();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef(null);
  const inputRef = useRef<DOMElement | null>(null);
  const [dimensions, setDimensions] = useState({width: 20, height: 10});
  const [inputOrigin, setInputOrigin] = useState<Pick<CursorPosition, 'x' | 'y'>>();
  const { columns } = useWindowSize();
  const { setCursorPosition } = useCursor();

  const availableInputWidth = Math.max(1, columns - 1 - (inputOrigin?.x ?? 0));
  const inputWidth = stringWidth(input);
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
  if (boxRef.current) {
    // Measure after Ink finishes calculating the Yoga layout
    const {width, height} = measureElement(boxRef.current);
    setDimensions({width, height});
  }
}, []);

  useEffect(() => {
    if (isLoading || !inputRef.current) {
      setInputOrigin(undefined);
      return;
    }

    const { x, y } = measureElement(inputRef.current);
    setInputOrigin({ x, y });
  }, [columns, dimensions, isLoading, messages]);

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
    setMessages(nextMessages);

    try {
      const response = await withSpinner(ollama.chat({
        model: MODEL,
        messages: nextMessages,
      }), 'Loading');
      const content = response.message.content;

      setMessages(
        (current) => [
          ...current,
          { role: 'assistant', content },
        ]
      );
    } catch (caughtError) {
      const message = caughtError instanceof Error? 
        caughtError.message
        : 'Unknown error';
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <Box flexDirection="column" padding={1}>
      <Text color="cyan">{`AILink`}</Text>
      <Text>{`Press :q or Ctrl+C to exit.`}</Text>

      {messages.map((message, index) => {
        if(message.role === 'user') {
          return (
          <Box key={index} marginTop={1}>
            <Text bold color='green'>
              You
            </Text>
            <Text>
              {`\n\n${message.content}`}
            </Text>
          </Box>
          )  
        }

        return (
          <Box key={index} marginTop={1} ref={boxRef}>
            <Text bold color='yellow'>
              Assistant
            </Text>
            <Text>{`\n\n`}</Text>
            <Reader
              source={message.content}
              height={dimensions.height}
              width={dimensions.width}
            />
          </Box>
        )
      })}

      {/* {isLoading && (
        <Box marginTop={1} alignItems="flex-end">
          <Text color="cyan">Loading...</Text>
        </Box>
      )}

      {error && (
        <Box marginTop={1} alignItems="flex-end">
          <Text color="red">Error</Text>
          <Text>{error}</Text>
        </Box>
      )}
 */}
      {!isLoading && (
        <Box marginTop={1} flexDirection="column">
          <Text color="green" bold>You =</Text>
          <Box
            ref={inputRef}
            marginTop={1}
            minHeight={1}
            alignSelf="flex-start"
          >
            <Text>{input}</Text>
          </Box>
        </Box>
      )}
    </Box>
  );
}

render(<Chat />);
