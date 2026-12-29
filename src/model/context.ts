import type { Message } from 'ollama';
import type { ContextUsageSnapshot, TokenUsage } from '../core/types.js';
import {
  DEFAULT_CHARS_PER_TOKEN,
  MESSAGE_OVERHEAD_TOKENS,
  TokenEstimator,
} from './tokens.js';

export { DEFAULT_CHARS_PER_TOKEN, MESSAGE_OVERHEAD_TOKENS, TokenEstimator } from './tokens.js';

/** Starting conservative estimate; calibrated per session from real token counts. */
export const CHARS_PER_TOKEN = DEFAULT_CHARS_PER_TOKEN;
const MIN_TRUNCATED_TOKENS = 32;
const TRUNCATION_MARKER = '\n…[truncated]';

export interface ContextBudget {
  /** Hard model context window (options.num_ctx). */
  numCtx: number;
  /** Tokens reserved for the model response (options.num_predict). */
  maxOutputTokens: number;
  /** Extra safety margin for chat-template framing. */
  marginTokens: number;
  /** Tokens available for message history. */
  maxInputTokens: number;
}

export interface ContextStats {
  limit: number;
  inputBudget: number;
  outputReserve: number;
  estimatedInputTokens: number;
  droppedMessages: number;
  truncatedMessages: number;
}

export interface ContextPreparation {
  messages: Message[];
  stats: ContextStats;
}

export function createContextBudget(
  numCtx: number,
  maxOutputTokens: number,
  marginTokens = 128,
): ContextBudget {
  if (!Number.isInteger(numCtx) || numCtx < 256) {
    throw new RangeError('numCtx must be an integer >= 256');
  }
  if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens >= numCtx) {
    throw new RangeError('maxOutputTokens must be between 1 and numCtx - 1');
  }
  const maxInputTokens = numCtx - maxOutputTokens - Math.max(0, marginTokens);
  if (maxInputTokens < 64) {
    throw new RangeError('Context budget too small: increase numCtx or reduce maxOutputTokens');
  }
  return { numCtx, maxOutputTokens, marginTokens, maxInputTokens };
}

const defaultEstimator = new TokenEstimator();

export function estimateTokens(text: string, estimator: TokenEstimator = defaultEstimator): number {
  return estimator.estimateTokens(text);
}

export function estimateMessageTokens(
  message: Message,
  estimator: TokenEstimator = defaultEstimator,
): number {
  return estimator.estimateMessageTokens(message);
}

/** Remove thinking/tool_name metadata before sending history back to the model. */
export function sanitizeMessage(message: Message): Message {
  const clean: Message = { role: message.role, content: message.content ?? '' };
  if (message.tool_calls?.length) {
    clean.tool_calls = message.tool_calls;
  }
  if (message.images?.length) {
    clean.images = message.images;
  }
  return clean;
}

function truncateMessage(
  message: Message,
  maxTokens: number,
  estimator: TokenEstimator,
): Message | null {
  const overhead = estimator.estimateMessageTokens({ role: message.role, content: '' });
  const availableChars = estimator.charsForTokens(maxTokens - overhead);
  if (availableChars <= TRUNCATION_MARKER.length) return null;

  const content = message.content ?? '';
  if (content.length <= availableChars) return message;

  const keep = availableChars - TRUNCATION_MARKER.length;
  return { role: message.role, content: content.slice(0, keep) + TRUNCATION_MARKER };
}

interface SelectionState {
  truncated: number;
  allowBoundaryTruncation: boolean;
}

/** Select as many messages as fit, walking from newest to oldest. */
function selectWithinBudget(
  ordered: Message[],
  budget: number,
  state: SelectionState,
  estimator: TokenEstimator,
): Message[] {
  const kept: Message[] = [];
  let used = 0;

  for (let i = ordered.length - 1; i >= 0; i--) {
    const message = ordered[i];
    const cost = estimator.estimateMessageTokens(message);
    if (used + cost <= budget) {
      kept.push(message);
      used += cost;
      continue;
    }

    const remaining = budget - used;
    const isNewest = i === ordered.length - 1;
    const mayTruncate = isNewest || (state.allowBoundaryTruncation && !state.truncated);
    if (mayTruncate && remaining >= MIN_TRUNCATED_TOKENS) {
      const truncated = truncateMessage(message, remaining, estimator);
      if (truncated) {
        kept.push(truncated);
        used += estimator.estimateMessageTokens(truncated);
        state.truncated++;
        continue;
      }
    }
  }

  return kept.reverse();
}

/**
 * Trim a conversation to fit within `budget.maxInputTokens`.
 *
 * Strategy:
 * 1. Always keep the current exchange (from the most recent user message onward).
 * 2. Fill remaining space with older exchanges, newest first.
 * 3. Re-attach system messages at the front.
 * 4. Truncate only the newest message and one boundary message if needed.
 */
export function prepareMessages(
  messages: Message[],
  budget: ContextBudget,
  estimator: TokenEstimator = defaultEstimator,
): ContextPreparation {
  const clean = messages.map(sanitizeMessage);
  const system = clean.filter((m) => m.role === 'system');
  const nonSystem = clean.filter((m) => m.role !== 'system');

  let anchor = -1;
  for (let i = nonSystem.length - 1; i >= 0; i--) {
    if (nonSystem[i].role === 'user') {
      anchor = i;
      break;
    }
  }

  const current = anchor >= 0 ? nonSystem.slice(anchor) : nonSystem;
  const older = anchor >= 0 ? nonSystem.slice(0, anchor) : [];

  const state: SelectionState = { truncated: 0, allowBoundaryTruncation: true };

  // System messages are highest priority: reserve their tokens before
  // selecting conversation turns so they are never evicted by a long chat.
  const turnReserve = nonSystem.length > 0 ? Math.min(MIN_TRUNCATED_TOKENS, budget.maxInputTokens) : 0;
  const systemKept = selectWithinBudget(system, budget.maxInputTokens - turnReserve, state, estimator);
  let remaining = budget.maxInputTokens - estimator.estimateMessages(systemKept);

  const currentKept = selectWithinBudget(current, remaining, state, estimator);
  remaining -= estimator.estimateMessages(currentKept);

  const olderKept = selectWithinBudget(older, remaining, state, estimator);

  const result = [...systemKept, ...olderKept, ...currentKept];
  const estimatedInputTokens = estimator.estimateMessages(result);

  return {
    messages: result,
    stats: {
      limit: budget.numCtx,
      inputBudget: budget.maxInputTokens,
      outputReserve: budget.maxOutputTokens,
      estimatedInputTokens,
      droppedMessages: clean.length - result.length,
      truncatedMessages: state.truncated,
    },
  };
}

export class ContextUsageTracker {
  private readonly initialBudget: ContextBudget;
  private budget: ContextBudget;
  private snapshot: ContextUsageSnapshot;
  private lastPreparation: ContextPreparation | undefined;

  constructor(
    budget: ContextBudget,
    readonly estimator: TokenEstimator = new TokenEstimator(),
    readonly maxOutputReserve = budget.maxOutputTokens,
  ) {
    this.initialBudget = budget;
    this.budget = budget;
    this.snapshot = this.initialSnapshot();
  }

  /** Switch to a per-turn budget (adaptive num_predict). */
  setBudget(budget: ContextBudget): void {
    this.budget = budget;
    this.snapshot = {
      ...this.snapshot,
      limit: budget.numCtx,
      inputBudget: budget.maxInputTokens,
      outputReserve: budget.maxOutputTokens,
    };
  }

  private initialSnapshot(): ContextUsageSnapshot {
    return {
      limit: this.budget.numCtx,
      inputBudget: this.budget.maxInputTokens,
      outputReserve: this.budget.maxOutputTokens,
      maxOutputReserve: this.maxOutputReserve,
      lastPromptTokens: 0,
      lastCompletionTokens: 0,
      projectedTokens: 0,
      percentUsed: 0,
      droppedMessages: 0,
      truncatedMessages: 0,
      charsPerToken: this.estimator.getCharsPerToken(),
      calibrationSamples: this.estimator.getSamples(),
    };
  }

  recordPreparation(preparation: ContextPreparation): ContextUsageSnapshot {
    this.lastPreparation = preparation;
    this.setBudget(createContextBudget(
      preparation.stats.limit,
      preparation.stats.outputReserve,
      this.budget.marginTokens,
    ));
    this.snapshot = {
      ...this.snapshot,
      droppedMessages: preparation.stats.droppedMessages,
      truncatedMessages: preparation.stats.truncatedMessages,
    };
    return this.snapshot;
  }

  /**
   * Calibrate estimates with Ollama's actual `prompt_eval_count` / `eval_count`.
   * Pass `{ calibrate: false }` when retry feedback made the prompt differ from
   * the prepared conversation history so the estimator sample is not polluted.
   */
  recordTurn(
    usage: TokenUsage,
    preparation?: ContextPreparation,
    options: { calibrate?: boolean } = {},
  ): ContextUsageSnapshot {
    const promptTokens = Math.max(0, usage.promptTokens);
    const completionTokens = Math.max(0, usage.completionTokens);
    const usedLastTurn = promptTokens + completionTokens;
    const effectivePreparation = preparation ?? this.lastPreparation;
    const shouldCalibrate = options.calibrate ?? true;
    if (effectivePreparation && shouldCalibrate) {
      this.estimator.observeTurn(effectivePreparation.messages, promptTokens);
    }
    const projectedTokens = Math.min(
      this.budget.numCtx,
      promptTokens + this.budget.maxOutputTokens,
    );

    this.snapshot = {
      ...this.snapshot,
      lastPromptTokens: promptTokens,
      lastCompletionTokens: completionTokens,
      projectedTokens,
      percentUsed: Math.min(100, Math.round((usedLastTurn / this.budget.numCtx) * 100)),
      droppedMessages: preparation?.stats.droppedMessages ?? this.snapshot.droppedMessages,
      truncatedMessages: preparation?.stats.truncatedMessages ?? this.snapshot.truncatedMessages,
      charsPerToken: this.estimator.getCharsPerToken(),
      calibrationSamples: this.estimator.getSamples(),
    };
    return this.snapshot;
  }

  getSnapshot(): ContextUsageSnapshot {
    return { ...this.snapshot };
  }

  reset(): void {
    this.budget = this.initialBudget;
    this.estimator.reset();
    this.lastPreparation = undefined;
    this.snapshot = this.initialSnapshot();
  }
}
