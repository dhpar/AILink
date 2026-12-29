import { z, type ZodError } from 'zod';
import type {
  AnyGuardrailProfile,
  GuardrailContext,
  GuardrailIssue,
  GuardrailProfile,
  GuardrailResult,
} from './types.js';

export function zodIssues(error: ZodError): GuardrailIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    message: issue.message,
    code: issue.code,
  }));
}

export function formatGuardrailIssues(issues: GuardrailIssue[]): string {
  return issues
    .map((issue) => (issue.path ? `${issue.path}: ${issue.message}` : issue.message))
    .join('; ');
}

/** Validate a user-input envelope with a profile's Zod schema and custom checks. */
export function validateGuardrailInput<TInput>(
  profile: GuardrailProfile<TInput, unknown>,
  raw: unknown,
  context: GuardrailContext,
): GuardrailResult<TInput> {
  const parsed = profile.inputSchema.safeParse(raw);
  if (!parsed.success) {
    return { success: false, issues: zodIssues(parsed.error) };
  }
  const extraIssues = profile.checkInput?.(parsed.data, context) ?? [];
  if (extraIssues.length > 0) {
    return { success: false, issues: extraIssues };
  }
  return { success: true, data: parsed.data };
}

/** Validate an already-parsed model-output payload with a profile's Zod schema. */
export function validateGuardrailOutput<TInput, TOutput>(
  profile: GuardrailProfile<TInput, TOutput>,
  raw: unknown,
  context: GuardrailContext,
): GuardrailResult<TOutput> {
  const parsed = profile.outputSchema.safeParse(raw);
  if (!parsed.success) {
    return { success: false, issues: zodIssues(parsed.error) };
  }
  return { success: true, data: parsed.data };
}

/** Parse raw JSON model output and validate it against a profile's output schema. */
export function validateStructuredOutput<TInput, TOutput>(
  profile: GuardrailProfile<TInput, TOutput>,
  raw: string,
  context: GuardrailContext,
): GuardrailResult<TOutput> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      success: false,
      issues: [{
        path: '',
        code: 'invalid_json',
        message: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
      }],
    };
  }
  return validateGuardrailOutput(profile, parsed, context);
}

/**
 * Derive the JSON Schema passed to Ollama's `format` option from a profile's
 * Zod output schema. Ollama's examples omit `$schema`, so we strip it.
 */
export function toOutputJsonSchema(profile: AnyGuardrailProfile): Record<string, unknown> {
  const schema = z.toJSONSchema(profile.outputSchema) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

/** Named registry of guardrail profiles shared by chat and future agents. */
export class GuardrailRegistry {
  private readonly profiles = new Map<string, AnyGuardrailProfile>();

  constructor(profiles: AnyGuardrailProfile[] = []) {
    for (const profile of profiles) {
      this.register(profile);
    }
  }

  register<TInput, TOutput>(profile: GuardrailProfile<TInput, TOutput>): this {
    if (!profile.name.trim()) {
      throw new Error('Guardrail profile name must not be empty');
    }
    if (this.profiles.has(profile.name)) {
      throw new Error(`Guardrail profile '${profile.name}' is already registered`);
    }
    this.profiles.set(profile.name, profile);
    return this;
  }

  get<TInput = unknown, TOutput = unknown>(name: string): GuardrailProfile<TInput, TOutput> {
    const profile = this.profiles.get(name);
    if (!profile) {
      const known = [...this.profiles.keys()].join(', ') || 'none';
      throw new Error(`Unknown guardrail profile '${name}'. Registered profiles: ${known}`);
    }
    return profile as GuardrailProfile<TInput, TOutput>;
  }

  has(name: string): boolean {
    return this.profiles.has(name);
  }

  names(): string[] {
    return [...this.profiles.keys()];
  }
}
