import type { ZodType } from 'zod';
import type { TokenEstimator } from '../model/tokens.js';

/** A single guardrail violation, normalized from Zod or custom checks. */
export interface GuardrailIssue {
  /** Dot-separated path inside the validated value ('' for the root). */
  path: string;
  message: string;
  code?: string;
}

export type GuardrailResult<T> =
  | { success: true; data: T }
  | { success: false; issues: GuardrailIssue[] };

/**
 * Context passed to context-aware guardrail checks.
 *
 * Future orchestration can enrich this with per-agent identifiers, model
 * capabilities, and budgets without changing the profile contract.
 */
export interface GuardrailContext {
  /** Guardrail profile being evaluated (for example `chat`). */
  profile: string;
  /** Calibrated token estimator for the active session/model. */
  estimator?: TokenEstimator;
  /** Maximum tokens available for the user prompt in the current context budget. */
  maxInputTokens?: number;
  /** Reserved for multi-agent orchestration: which agent owns this request. */
  agentId?: string;
  /** Reserved for multi-model orchestration: which model produced the output. */
  model?: string;
}

/**
 * A named pair of input/output Zod schemas for one kind of model exchange.
 *
 * Profiles are the seam for multi-model / multi-agent orchestration: a chat
 * agent, a planner agent, or a tool-using agent can each register its own
 * profile while sharing the same validation and retry pipeline.
 */
export interface GuardrailProfile<TInput = unknown, TOutput = unknown> {
  name: string;
  description?: string;
  /** Zod schema for the user-input envelope of this profile. */
  inputSchema: ZodType<TInput>;
  /** Zod schema for the structured model-output payload of this profile. */
  outputSchema: ZodType<TOutput>;
  /** Extra context-aware input checks run after the Zod schema succeeds. */
  checkInput?: (input: TInput, context: GuardrailContext) => GuardrailIssue[];
}

// Registry entries are heterogeneous; validation functions restore the type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGuardrailProfile = GuardrailProfile<any, any>;
