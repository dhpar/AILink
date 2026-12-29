import { useApp, useInput } from 'ink';
import { useEffect, useState } from 'react';
import type { Message } from 'ollama';
import { session } from '../core/session.js';
import type { ChatSnapshot, ContextUsageSnapshot, SessionPhase, ThinkMode } from '../core/types.js';

export interface IModel {
  messages: Message[];
  isLoading: boolean;
  error: string | null;
  phase?: SessionPhase;
  startupStatus?: string;
  thinkMode?: ThinkMode;
  lastThink?: boolean;
  input: string;
  lastThinking?: string;
  usage?: ContextUsageSnapshot;
}

export default function useModel(): IModel {
  const { exit } = useApp();
  const [snapshot, setSnapshot] = useState<ChatSnapshot>(() => session.getSnapshot());
  const [input, setInput] = useState('');

  useEffect(() => session.bus.subscribe((event) => {
    if (event.type === 'state:changed') {
      setSnapshot(event.snapshot);
    }
  }), []);

  useInput((characters, key) => {
    if (key.ctrl && characters === 'c') {
      exit();
      return;
    }

    if (snapshot.isLoading) return;

    if (key.return) {
      const prompt = input.trim();
      if (!prompt) return;
      setInput('');
      if (prompt.toLowerCase() === ':q') {
        exit();
        return;
      }
      if (prompt.toLowerCase() === ':clear') {
        session.clear();
        return;
      }
      if (prompt.toLowerCase() === ':think' || prompt.toLowerCase() === ':nothink' || prompt.toLowerCase() === ':auto') {
        session.setThinkMode(prompt.toLowerCase().slice(1) as ThinkMode);
        return;
      }
      void session.submit(prompt);
      return;
    }

    if (key.backspace || key.delete) {
      setInput((current) => current.slice(0, -1));
      return;
    }

    if (!key.escape && !key.upArrow && !key.downArrow &&
        !key.leftArrow && !key.rightArrow && !key.tab) {
      setInput((current) => current + characters);
    }
  });

  return {
    messages: snapshot.messages,
    isLoading: snapshot.isLoading,
    error: snapshot.error,
    phase: snapshot.phase,
    startupStatus: snapshot.startupStatus,
    thinkMode: snapshot.thinkMode,
    lastThink: snapshot.lastThink,
    lastThinking: snapshot.lastThinking,
    usage: snapshot.usage,
    input,
  };
}
