import { useApp, useInput } from 'ink';
import ollama, { type Message } from 'ollama';
import { useEffect, useState } from 'react';
import { spawn } from "node:child_process";

const MODEL = 'gemma4:e2b-it-qat';

async function waitForOllama(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await ollama.list(); // health check
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error("Ollama server did not become ready.");
}

async function ensureOllamaReady(model: string) {
  // 1) Ensure server is running
  try {
    await ollama.list();
  } catch {
    // Start `ollama serve` only if not already reachable.
    // On systems where Ollama runs as a service, this may fail with "address in use" - that's fine if it's already up.
    const child = spawn("ollama", ["serve"], {
      detached: true,
      stdio: "ignore",
      shell: process.platform === "win32", // helps on Windows PATH resolution
    });
    child.unref();
    await waitForOllama();
  }

  // 2) Ensure model is pulled
  const { models } = await ollama.list();
  const hasModel = models.some((m) => m.name === model || m.model === model);
  if (!hasModel) {
    // This downloads it; you may want to surface progress in the UI/log.
    await ollama.pull({ model });
  }
}

export default function useModel() {
    const { exit } = useApp();
    const [messages, setMessages] = useState<Message[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [input, setInput] = useState('');
    
    ensureOllamaReady(MODEL)
        .catch((err) => {
            console.error("Failed to ensure Ollama is ready:", err);
            setError(err instanceof Error ? err.message : String(err));
        });
    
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
        setMessages([
            ...nextMessages,
            { role: 'assistant', content: '', thinking: '' },
        ]);

        try {
            await ensureOllamaReady(MODEL);
            const stream = await ollama.chat({
                model: MODEL,
                messages: nextMessages,
                stream: true,
                think: true,
                keep_alive: "10m"
            });

            let content = '';
            let thinking = '';
            let tool_calls: NonNullable<Message['tool_calls']> = [];
            let tool_name = '';

            for await (const part of stream) {
                content += part.message?.content ?? '';
                thinking += part.message?.thinking ?? '';
                tool_calls = [...tool_calls, ...(part.message?.tool_calls ?? [])];
                tool_name += part.message?.tool_name ?? '';

                setMessages([
                    ...nextMessages,
                    { role: 'assistant', content, thinking, tool_calls, tool_name },
                ]);
            }
        } catch (caughtError) {
            const message = caughtError instanceof Error
                ? caughtError.message
                : 'Unknown error';
            setError(message);
            setMessages([
                ...nextMessages,
                { role: 'assistant', content: `Error: ${message}` },
            ]);
        } finally {
            setIsLoading(false);
        }
    }

    return { messages, isLoading, error, input };
}

export interface IModel {
	messages: Message[];
	isLoading: boolean;
	error: string | null;
	input: string;
}