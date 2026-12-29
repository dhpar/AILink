import type { Message } from 'ollama';

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  loadDurationNs: number;
  promptEvalDurationNs: number;
  evalDurationNs: number;
  totalDurationNs: number;
}

export interface ContextUsageSnapshot {
  /** Model context window (options.num_ctx). */
  limit: number;
  /** Tokens available for the message history on the next turn. */
  inputBudget: number;
  /** Tokens reserved for the next model response (adaptive num_predict). */
  outputReserve: number;
  /** Hard ceiling for outputReserve (AILINK_NUM_PREDICT). */
  maxOutputReserve: number;
  /** Actual prompt token count reported by Ollama on the last completed turn. */
  lastPromptTokens: number;
  /** Actual completion token count (including thinking) on the last turn. */
  lastCompletionTokens: number;
  /** Conservative projection of the next turn's total context usage. */
  projectedTokens: number;
  /** Percentage of `limit` used, 0-100. */
  percentUsed: number;
  /** Number of messages dropped by the budget manager on the last turn. */
  droppedMessages: number;
  /** Number of messages truncated by the budget manager on the last turn. */
  truncatedMessages: number;
  /** Calibrated characters-per-token estimate for this session. */
  charsPerToken: number;
  /** Number of successful real-token calibration samples. */
  calibrationSamples: number;
}

export type SessionPhase = 'starting' | 'downloading' | 'warming' | 'ready' | 'error';
export type ThinkMode = 'auto' | 'on' | 'off';

export interface ChatSnapshot {
  messages: Message[];
  isLoading: boolean;
  error: string | null;
  phase: SessionPhase;
  startupStatus: string;
  thinkMode: ThinkMode;
  /** Whether the most recent turn requested thinking from the model. */
  lastThink: boolean;
  /** Thinking text of the current/latest turn, kept out of message history. */
  lastThinking: string;
  usage: ContextUsageSnapshot;
}

export type HarnessEvent =
  | { type: 'session:progress'; phase: SessionPhase; status: string }
  | { type: 'session:ready'; model: string; numCtx: number }
  | { type: 'turn:start'; messages: Message[] }
  | { type: 'state:changed'; snapshot: ChatSnapshot }
  | { type: 'error'; message: string };
