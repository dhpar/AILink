import type { ThinkMode } from '../core/types.js';

export interface ThinkDecision {
  /** Whether Ollama's `think` option should be enabled for this turn. */
  think: boolean;
  /** Prompt with any per-turn `/think` or `/nothink` directive removed. */
  prompt: string;
}

export interface ThinkOptions {
  mode: ThinkMode;
  /** Global ceiling from `AILINK_THINK`; auto/forced thinking never exceeds it. */
  configThink: boolean;
}

const COMPLEX_MARKERS =
  /\b(why|how|explain|analyze|analyse|compare|plan|debug|design|refactor|reason|prove|step[- ]by[- ]step|implement|architect|summarize|evaluate)\b|```|\n/i;
const SIMPLE_MAX_CHARS = 80;

/**
 * Decide thinking deterministically per turn.
 *
 * `/think` and `/nothink` prefixes override the session mode for one turn;
 * `:think`, `:nothink`, and `:auto` commands set the session mode.
 * `configThink` is always a ceiling so `AILINK_THINK=false` is respected.
 */
export function decideThink(input: string, options: ThinkOptions): ThinkDecision {
  let prompt = input.trim();
  let forced: boolean | undefined;

  if (/^\/think(?:\s|$)/i.test(prompt)) {
    forced = true;
    prompt = prompt.replace(/^\/think\s*/i, '').trim();
  } else if (/^\/nothink(?:\s|$)/i.test(prompt)) {
    forced = false;
    prompt = prompt.replace(/^\/nothink\s*/i, '').trim();
  }

  let think: boolean;
  if (forced !== undefined) {
    think = forced && options.configThink;
  } else if (options.mode === 'on') {
    think = options.configThink;
  } else if (options.mode === 'off') {
    think = false;
  } else {
    think = options.configThink &&
      (prompt.length > SIMPLE_MAX_CHARS || COMPLEX_MARKERS.test(prompt));
  }

  return { think, prompt };
}

export interface OutputReserveOptions {
  /** Lower bound for num_predict. */
  min: number;
  /** Upper bound for num_predict (AILINK_NUM_PREDICT). */
  max: number;
  /** Multiplier on the EWMA of real completion tokens. */
  safetyFactor?: number;
  /** Extra headroom over the scaled EWMA, in tokens. */
  bufferTokens?: number;
  /** EWMA weight for the newest observation. */
  alpha?: number;
  /** Minimum num_predict kept for thinking turns (clamped to max). */
  thinkMinReserve?: number;
}

const DEFAULT_THINK_MIN_RESERVE = 512;

/**
 * Adaptive num_predict controller.
 *
 * Reserves the full ceiling until a real `eval_count` is observed, then sizes
 * the next reply from an EWMA of actual completions (thinking included) with
 * a safety factor and fixed buffer. Shorter replies give more of `num_ctx`
 * back to message history without risking truncation.
 *
 * Thinking and non-thinking turns keep separate EWMAs: `eval_count` includes
 * thinking tokens, so short non-thinking replies must not shrink the reserve
 * for the next thinking turn below what reasoning + the JSON envelope need.
 */
export class OutputReserveController {
  private readonly min: number;
  private readonly max: number;
  private readonly safetyFactor: number;
  private readonly bufferTokens: number;
  private readonly alpha: number;
  private readonly thinkMinReserve: number;
  private ewma: number | undefined;
  private thinkEwma: number | undefined;

  constructor(options: OutputReserveOptions) {
    if (!Number.isFinite(options.min) || !Number.isFinite(options.max) || options.min < 1 || options.max < options.min) {
      throw new RangeError('Output reserve requires 1 <= min <= max');
    }
    this.min = Math.floor(options.min);
    this.max = Math.floor(options.max);
    this.safetyFactor = options.safetyFactor ?? 1.5;
    this.bufferTokens = options.bufferTokens ?? 64;
    this.alpha = options.alpha ?? 0.4;
    const thinkFloor = options.thinkMinReserve ?? DEFAULT_THINK_MIN_RESERVE;
    this.thinkMinReserve = Math.max(this.min, Math.min(this.max, Math.floor(thinkFloor)));
  }

  getReserve(think = false): number {
    const ewma = think ? this.thinkEwma : this.ewma;
    if (ewma === undefined) return this.max;
    const target = Math.ceil(ewma * this.safetyFactor + this.bufferTokens);
    const floor = think ? this.thinkMinReserve : this.min;
    return Math.max(floor, Math.min(this.max, target));
  }

  recordCompletion(tokens: number, think = false): void {
    const observed = Math.max(0, tokens);
    if (think) {
      this.thinkEwma = this.thinkEwma === undefined
        ? observed
        : this.alpha * observed + (1 - this.alpha) * this.thinkEwma;
    } else {
      this.ewma = this.ewma === undefined
        ? observed
        : this.alpha * observed + (1 - this.alpha) * this.ewma;
    }
  }

  reset(): void {
    this.ewma = undefined;
    this.thinkEwma = undefined;
  }
}
