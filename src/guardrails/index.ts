import { chatGuardrailProfile } from './chat.js';
import { GuardrailRegistry } from './registry.js';

export * from './types.js';
export * from './registry.js';
export * from './chat.js';

/**
 * Built-in profiles. Future agents/models can register additional profiles on
 * a dedicated registry passed to their runner (or extend this factory).
 */
export function createDefaultGuardrailRegistry(): GuardrailRegistry {
  return new GuardrailRegistry([chatGuardrailProfile]);
}

export const defaultGuardrails = createDefaultGuardrailRegistry();
