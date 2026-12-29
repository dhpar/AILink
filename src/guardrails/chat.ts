import { z } from 'zod';
import type { TokenEstimator } from '../model/tokens.js';
import type { GuardrailProfile } from './types.js';

export const CHAT_PROFILE = 'chat';

/** User-input envelope for the default chat profile. */
export const ChatUserInputSchema = z.object({
  prompt: z.string().trim().min(1, 'Prompt must not be empty'),
}).strict();

export type ChatUserInput = z.infer<typeof ChatUserInputSchema>;

/**
 * Structured model-output envelope for chat. The model must return a JSON
 * object matching this schema; `content` is markdown rendered in the TUI and
 * stored in message history.
 */
export const ChatModelOutputSchema = z.object({
  content: z.string().trim().min(1, 'Model content must not be empty'),
}).strict();

export type ChatModelOutput = z.infer<typeof ChatModelOutputSchema>;

/** Estimated token cost of a user prompt message (text + per-message overhead). */
export function estimateChatPromptTokens(prompt: string, estimator: TokenEstimator): number {
  return estimator.estimateMessageTokens({ role: 'user', content: prompt });
}

export const chatGuardrailProfile: GuardrailProfile<ChatUserInput, ChatModelOutput> = {
  name: CHAT_PROFILE,
  description: 'Single-agent chat: free-form user prompt and a JSON assistant envelope with markdown content.',
  inputSchema: ChatUserInputSchema,
  outputSchema: ChatModelOutputSchema,
  checkInput(input, context) {
    if (context.maxInputTokens === undefined || !context.estimator) return [];
    const promptTokens = estimateChatPromptTokens(input.prompt, context.estimator);
    if (promptTokens > context.maxInputTokens) {
      return [{
        path: 'prompt',
        code: 'prompt_too_long',
        message:
          `Prompt needs ~${promptTokens} tokens, which exceeds the ${context.maxInputTokens}-token ` +
          'input budget. Shorten the prompt or reduce history.',
      }];
    }
    return [];
  },
};

const CONTENT_FIELD = /"content"\s*:\s*"/;

function tryParseCompleteContent(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const content = (parsed as { content?: unknown }).content;
      if (typeof content === 'string') return content;
    }
  } catch {
    // Partial or malformed JSON; fall through to tolerant extraction.
  }
  return null;
}

/**
 * Extract the markdown `content` from a possibly incomplete JSON response so
 * the TUI can stream the structured payload before the model finishes.
 *
 * Handles streaming JSON string escapes, including `\uXXXX` sequences when
 * all four hex digits have arrived.
 */
export function extractPartialChatContent(raw: string): string {
  if (!raw) return '';
  const complete = tryParseCompleteContent(raw);
  if (complete !== null) return complete;

  const match = CONTENT_FIELD.exec(raw);
  if (!match) return '';
  let index = match.index + match[0].length;
  let output = '';

  while (index < raw.length) {
    const char = raw[index];
    if (char === '"') break;

    if (char === '\\') {
      const next = raw[index + 1];
      if (next === undefined) break;
      switch (next) {
        case '"': output += '"'; index += 2; break;
        case '\\': output += '\\'; index += 2; break;
        case '/': output += '/'; index += 2; break;
        case 'b': output += '\b'; index += 2; break;
        case 'f': output += '\f'; index += 2; break;
        case 'n': output += '\n'; index += 2; break;
        case 'r': output += '\r'; index += 2; break;
        case 't': output += '\t'; index += 2; break;
        case 'u': {
          const hex = raw.slice(index + 2, index + 6);
          if (/^[0-9a-fA-F]{4}$/.test(hex)) {
            output += String.fromCharCode(Number.parseInt(hex, 16));
            index += 6;
          } else {
            // Unicode escape is still streaming in; stop until more arrives.
            index = raw.length;
          }
          break;
        }
        default:
          output += next;
          index += 2;
      }
      continue;
    }

    output += char;
    index += 1;
  }

  return output;
}
