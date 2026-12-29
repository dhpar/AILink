import type { Message } from 'ollama';

export const DEFAULT_CHARS_PER_TOKEN = 3.5;
export const MESSAGE_OVERHEAD_TOKENS = 4;
/** Clamp calibrated values so a single noisy turn cannot destabilize trimming. */
export const MIN_CHARS_PER_TOKEN = 2.0;
export const MAX_CHARS_PER_TOKEN = 8.0;
const CALIBRATION_ALPHA = 0.35;
const MIN_CALIBRATION_DELTA_CHARS = 32;
const MIN_CALIBRATION_DELTA_TOKENS = 16;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function messageChars(message: Message): number {
  const toolChars = message.tool_calls?.length ? JSON.stringify(message.tool_calls).length : 0;
  return (message.content?.length ?? 0) + toolChars;
}

function isPrefix(prefix: Message[], full: Message[]): boolean {
  if (prefix.length >= full.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    const a = prefix[i];
    const b = full[i];
    if (a.role !== b.role || (a.content ?? '') !== (b.content ?? '')) return false;
    if (JSON.stringify(a.tool_calls ?? []) !== JSON.stringify(b.tool_calls ?? [])) return false;
  }
  return true;
}

/**
 * Token estimator calibrated from Ollama's real `prompt_eval_count`.
 *
 * Fixed chat-template framing and per-message wrappers cancel out when
 * comparing consecutive prompts that share a prefix, so the marginal
 * chars-per-token ratio measures the model's tokenization of the new text
 * without needing to know the template's exact overhead.
 */
export class TokenEstimator {
  private charsPerToken = DEFAULT_CHARS_PER_TOKEN;
  private samples = 0;
  private lastMessages: Message[] | undefined;
  private lastRealPromptTokens = 0;

  getCharsPerToken(): number {
    return this.charsPerToken;
  }

  getSamples(): number {
    return this.samples;
  }

  estimateTokens(text: string): number {
    if (!text) return 0;
    return Math.ceil(text.length / this.charsPerToken);
  }

  estimateMessageTokens(message: Message): number {
    let tokens = this.estimateTokens(message.content ?? '') + MESSAGE_OVERHEAD_TOKENS;
    if (message.tool_calls?.length) {
      tokens += this.estimateTokens(JSON.stringify(message.tool_calls));
    }
    if (message.images?.length) {
      // Images are encoded separately; account for a conservative floor.
      tokens += 256 * message.images.length;
    }
    return tokens;
  }

  estimateMessages(messages: Message[]): number {
    return messages.reduce((sum, message) => sum + this.estimateMessageTokens(message), 0);
  }

  charsForTokens(tokens: number): number {
    return Math.floor(tokens * this.charsPerToken);
  }

  /** Returns true if this turn produced a valid calibration sample. */
  observeTurn(currentMessages: Message[], realPromptTokens: number): boolean {
    const previous = this.lastMessages;
    const previousTokens = this.lastRealPromptTokens;
    this.lastMessages = currentMessages.map((message) => ({ ...message }));
    this.lastRealPromptTokens = realPromptTokens;

    if (!previous || previousTokens <= 0 || realPromptTokens <= previousTokens) {
      return false;
    }
    if (!isPrefix(previous, currentMessages)) {
      return false;
    }

    const added = currentMessages.slice(previous.length);
    const addedChars = added.reduce((sum, message) => sum + messageChars(message), 0);
    const addedTokens = realPromptTokens - previousTokens;
    if (addedChars < MIN_CALIBRATION_DELTA_CHARS || addedTokens < MIN_CALIBRATION_DELTA_TOKENS) {
      return false;
    }

    const observed = clamp(addedChars / addedTokens, MIN_CHARS_PER_TOKEN, MAX_CHARS_PER_TOKEN);
    const updated = clamp(
      this.charsPerToken + CALIBRATION_ALPHA * (observed - this.charsPerToken),
      MIN_CHARS_PER_TOKEN,
      MAX_CHARS_PER_TOKEN,
    );
    this.charsPerToken = Math.round(updated * 100) / 100;
    this.samples++;
    return true;
  }

  reset(): void {
    this.charsPerToken = DEFAULT_CHARS_PER_TOKEN;
    this.samples = 0;
    this.lastMessages = undefined;
    this.lastRealPromptTokens = 0;
  }
}
