import { useApp, useInput } from 'ink';
import { useEffect, useRef, useState } from 'react';
import type { Message } from 'ollama';
import { session } from '../core/session.js';
import type { ChatSnapshot, ContextUsageSnapshot, SessionPhase, ThinkMode } from '../core/types.js';

export interface IModel {
  /** Active Ollama model tag (`AILINK_MODEL` in `.env`, swappable via `setModel`). */
  model: string;
  numCtx: number;
  setModel: (model: string) => void;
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
  attempt?: number;
  retriesUsed?: number;
  maxRetries?: number;
  /** Live token estimate for the current input box text. */
  inputTokens?: number;
  /** Live character count for the current input box text. */
  inputChars?: number;
  /** Current token budget available to a user prompt. */
  inputTokenLimit?: number;
  /** Character limit equivalent to the current prompt token budget. */
  inputCharLimit?: number;
  /** Token budget for assistant responses (latest/current output reserve). */
  replyTokenLimit?: number;
  /** Character limit equivalent to the reply token budget. */
  replyCharLimit?: number;
  /** Per-message estimated tokens and exact characters, aligned with `messages`. */
  messageMetrics?: Array<{ tokens: number; chars: number }>;
}

export default function useModel(): IModel {
  const { exit } = useApp();
  const [snapshot, setSnapshot] = useState<ChatSnapshot>(() => session.getSnapshot());
  const [input, setInput] = useState('');
  const lastDraftSeq = useRef(0);

  useEffect(() => session.bus.subscribe((event) => {
    if (event.type === 'state:changed') {
      setSnapshot(event.snapshot);
    }
  }), []);

  // Rejected prompts (input or output guardrail) are restored for editing.
  useEffect(() => {
    const draft = snapshot.inputDraft;
    if (draft && draft.seq !== lastDraftSeq.current) {
      lastDraftSeq.current = draft.seq;
      setInput(draft.text);
    }
  }, [snapshot.inputDraft]);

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
        !key.leftArrow && !key.rightArrow && !key.tab &&
        !key.pageUp && !key.pageDown && !key.home && !key.end &&
        !key.ctrl) {
      setInput((current) => current + characters);
    }
  });

  const inputTokenLimit = session.getPromptBudgetTokens(input);
  const replyTokenLimit = snapshot.usage.outputReserve;

  return {
    model: snapshot.model,
    numCtx: snapshot.numCtx,
    setModel: (model: string) => session.setModel(model),
    messages: snapshot.messages,
    isLoading: snapshot.isLoading,
    error: snapshot.error,
    phase: snapshot.phase,
    startupStatus: snapshot.startupStatus,
    thinkMode: snapshot.thinkMode,
    lastThink: snapshot.lastThink,
    lastThinking: snapshot.lastThinking,
    usage: snapshot.usage,
    attempt: snapshot.attempt,
    retriesUsed: snapshot.retriesUsed,
    maxRetries: snapshot.maxRetries,
    inputTokens: session.estimatePromptTokens(input),
    inputChars: session.estimatePromptChars(input),
    inputTokenLimit,
    inputCharLimit: session.getCharLimitForTokens(inputTokenLimit),
    replyTokenLimit,
    replyCharLimit: session.getCharLimitForTokens(replyTokenLimit),
    messageMetrics: snapshot.messages.map((message) => session.measureMessage(message)),
    input,
  };
}
