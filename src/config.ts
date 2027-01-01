import { loadEnvFile } from './env.js';

// Load `.env` before any config is read; real environment variables win.
loadEnvFile();

export interface HarnessConfig {
  /** Ollama model tag used by the main chat loop. */
  model: string;
  /** Optional Ollama server URL (OLLAMA_HOST); defaults to ollama-js's 127.0.0.1:11434. */
  host?: string;
  /** Hard context window passed to Ollama via `options.num_ctx`. */
  numCtx: number;
  /** Upper bound for tokens generated per turn (adaptive num_predict ceiling). */
  numPredict: number;
  /** Lower bound for the adaptive output reserve. */
  minNumPredict: number;
  /** Ollama keep_alive duration. */
  keepAlive: string;
  /** Whether to request thinking tokens from the model. */
  think: boolean;
  /** Extra tokens reserved for chat-template and framing overhead. */
  contextMarginTokens: number;
  /** Retries allowed after a model output fails guardrail validation. */
  outputRetries: number;
}

/** 8K is the largest context we allow on a 6GB VRAM GPU by default. */
export const HARD_MAX_NUM_CTX = 8192;
export const DEFAULT_NUM_CTX = 4096;
export const DEFAULT_MODEL = 'gemma4:e2b-it-qat';
export const DEFAULT_OUTPUT_RETRIES = 1;
export const MAX_OUTPUT_RETRIES = 3;

function readPositiveInt(name: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

function readNonNegativeInt(name: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.min(parsed, max);
}

export function loadConfig(): HarnessConfig {
  const numCtx = readPositiveInt('AILINK_NUM_CTX', DEFAULT_NUM_CTX, HARD_MAX_NUM_CTX);
  const defaultNumPredict = Math.max(128, Math.min(1024, Math.floor(numCtx * 0.25)));
  const numPredict = readPositiveInt('AILINK_NUM_PREDICT', defaultNumPredict, Math.max(128, numCtx - 128));
  const minNumPredict = Math.min(
    128,
    readPositiveInt('AILINK_NUM_PREDICT_MIN', 128, numPredict),
  );
  const thinkEnv = process.env.AILINK_THINK?.toLowerCase();

  return {
    model: process.env.AILINK_MODEL?.trim() || DEFAULT_MODEL,
    host: process.env.OLLAMA_HOST?.trim() || undefined,
    numCtx,
    numPredict,
    minNumPredict,
    keepAlive: process.env.AILINK_KEEP_ALIVE?.trim() || '10m',
    think: thinkEnv !== '0' && thinkEnv !== 'false',
    contextMarginTokens: 128,
    outputRetries: readNonNegativeInt('AILINK_OUTPUT_RETRIES', DEFAULT_OUTPUT_RETRIES, MAX_OUTPUT_RETRIES),
  };
}
