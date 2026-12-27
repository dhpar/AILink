import type { ToolCall } from 'ollama';

/**
 * Merge streamed tool calls by their position in the response.
 *
 * Ollama may emit a tool call across several chunks (name first, then
 * arguments) or repeat a complete call. Index-based merging handles both
 * without duplicating call entries.
 */
export function mergeToolCalls(existing: ToolCall[], incoming: ToolCall[]): ToolCall[] {
  if (!incoming.length) return existing;

  const merged: ToolCall[] = existing.map((call) => ({
    function: {
      name: call.function?.name ?? '',
      arguments: { ...(call.function?.arguments ?? {}) },
    },
  }));

  incoming.forEach((call, index) => {
    const target = merged[index] ?? { function: { name: '', arguments: {} } };
    const name = call.function?.name ?? '';
    if (name) {
      target.function.name = name;
    }
    target.function.arguments = {
      ...target.function.arguments,
      ...(call.function?.arguments ?? {}),
    };
    merged[index] = target;
  });

  return merged;
}
