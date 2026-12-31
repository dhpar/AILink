# Guardrails

AILink uses [Zod](https://zod.dev/) schemas as guardrails for model exchanges. Today the guardrails protect the single-agent terminal chat; the module is structured around named **guardrail profiles** so future multi-model / multi-agent orchestration can register stricter or different schemas per agent without rewriting validation.

## Current Behavior (Chat Profile)

The built-in profile is `chat` in `src/guardrails/chat.ts`.

### User input

- The prompt is validated after trimming and after handling TUI commands (`:q`, `:clear`, `:think`, `:nothink`, `:auto`) and stripping per-turn `/think` / `/nothink` directives.
- Zod enforces a non-empty `{ prompt: string }` envelope (`ChatUserInputSchema`).
- A context-aware check rejects prompts whose estimated token cost (message text + per-message overhead, using the session's calibrated estimator) exceeds the current input-token budget. The budget is derived from `num_ctx`, the adaptive output reserve, and the framing margin.
- If validation fails:
  - the prompt is **not** sent to Ollama;
  - an `Input guardrail: ...` error is shown in the TUI;
  - the original text (including any `/think` directive) is placed back into the input box for editing.

### Model output

- Chat responses are requested as structured JSON using Ollama's `format` option. The JSON Schema is derived from the Zod output schema with `z.toJSONSchema()`, with `$schema` removed. This relies on Ollama structured-output support for the selected model/version; if the model ignores `format`, invalid replies are handled by the validation retry/failure path below.
- The chat output envelope is `ChatModelOutputSchema`: a strict object with a single non-empty `content` string. `content` holds the assistant's markdown answer; history stores the parsed `content`, not the JSON wrapper.
- While streaming, `extractPartialChatContent()` tolerantly decodes the partial `content` string (including JSON escapes and `\uXXXX`) so markdown appears live in the TUI.
- When the stream finishes, the raw content is parsed as JSON and validated with Zod.
- Ollama `thinking` text and `tool_calls` are still streamed/merged separately and are not part of the JSON envelope.

### Retries and failure handling

- If the final output fails JSON parsing or Zod validation, AILink retries with a corrective system message describing the validation issues. The number of retries is controlled by `AILINK_OUTPUT_RETRIES` (default `1`, max `3`; `0` disables retries).
- When Ollama reports `done_reason=length` (the reply was cut off by `num_predict`), the truncation is included in the validation issues and `num_predict` is expanded (up to `AILINK_NUM_PREDICT`) for the retry. Thinking turns also reserve separate, thinking-aware output headroom so a previous short non-thinking reply cannot shrink `num_predict` below what reasoning plus the JSON envelope require.
- While retrying, partial output is cleared, and the UI shows progress:
  - the assistant loading indicator reads `Retrying 1/1` (or the configured maximum);
  - the thinking side panel shows meter bars for `attempt X/Y` and `retry R/M`;
  - the context sidebar shows a retry meter bar (`retry R/M`) for the current/last turn.
- Each retry emits a `turn:retry` event with `attempt`, `maxAttempts`, and the guardrail issues.
- If every attempt fails:
  - a red `Output guardrail rejected the model response after N attempt(s): ...` error is shown;
  - the entire failed turn (including the user prompt) is removed from conversation history;
  - the original prompt is restored into the input box so the user can edit and resend it;
  - token usage for the final attempt is still recorded; estimator calibration is skipped for retried turns.
- Transport/model errors (for example Ollama failing to respond) keep the previous behavior: the error is shown, the user message stays in history, and the response is not committed.

### UX additions

- **Prompt meters (active and history):** every user prompt shows two `MetricMeter` rows — estimated tokens (`~N/budget tok`) against the current input token budget, and exact characters (`N/budget chars`) against the equivalent character limit derived from that token budget via the calibrated estimator (`charsForTokens(budget - messageOverhead)`). The active input updates as you type and strips `/think` directives the same way `submit()` does; prompts kept in history use the same measurement against the current budget. The bar and active border turn yellow at 75%, red at 90% or over budget.
- **Response meters:** every assistant response shows estimated tokens (`~N/budget tok`) against the output reserve (`num_predict`) and exact characters (`N/budget chars`) against the equivalent character limit. Metrics update live while the response streams. Character limits are derived UI limits, not a separate model constraint.
- **Retry visibility:** the context sidebar shows a retry meter bar for the latest turn, and the thinking side panel shows attempt and retry meter bars; the loading indicator switches to a retrying label during retries. All of these use the shared `MeterBar` component (`src/components/MeterBar.tsx`), which the context bar also uses for its segmented display; `MetricMeter` wraps it for single-value bars with a fraction/unit label.

## Configuration

| Variable | Default | Description |
|---|---|---|
| `AILINK_OUTPUT_RETRIES` | `1` | Retries after a model output fails JSON/Schema validation. Clamped to `0..3`. |

The existing `AILINK_NUM_CTX`, `AILINK_NUM_PREDICT`, and reserve settings determine the input token budget used by the input guardrail.

## Architecture

```text
src/guardrails/
├── types.ts     # GuardrailProfile, GuardrailContext, result/issue types
├── registry.ts  # GuardrailRegistry, validate* helpers, Zod -> JSON Schema
├── chat.ts      # Chat schemas, token-budget check, partial JSON streaming
└── index.ts     # Default registry + public exports
```

Key APIs:

- `GuardrailRegistry` — stores named profiles; duplicate names and unknown lookups throw.
- `GuardrailProfile<TInput, TOutput>` — `inputSchema`, `outputSchema`, optional context-aware `checkInput`.
- `validateGuardrailInput(profile, raw, context)` — Zod parse + extra checks.
- `validateStructuredOutput(profile, rawJson, context)` — JSON.parse + Zod validation.
- `toOutputJsonSchema(profile)` — derives the Ollama `format` schema from the Zod output schema.
- `defaultGuardrails` — built-in registry containing the `chat` profile.
- `ChatSession` accepts optional `guardrails` and `profile` dependencies; the default is `defaultGuardrails` / `'chat'`.

`GuardrailContext` already carries orchestration hooks (`agentId`, `model`, `estimator`, `maxInputTokens`) so per-agent checks can use them later.

## Planning for Multi-Model / Multi-Agent Orchestration

The current implementation is intentionally limited to one profile, but the seams are in place:

1. **Per-agent profiles.** Register additional profiles (for example `planner`, `researcher`, `coder`, `tool-router`) with their own `{ inputSchema, outputSchema, checkInput }`. Each profile can require strict JSON payloads (steps, plans, tool calls) and derive its Ollama `format` schema automatically.
2. **Per-agent runners.** Today `ChatSession.submit()` owns the chat retry loop. A future orchestrator can extract that loop into a runner shared by all agents, taking a profile name, model, retry budget, and event sink. Agents should keep the same pattern: validate input → build `format` schema → stream → parse/validate → retry with feedback → commit or restore.
3. **Model selection per profile.** `GuardrailContext.model` and `agentId` allow a profile or runner to vary schemas/checks by model or agent. Models without JSON-schema support can be flagged so the orchestrator can choose prompt-only fallback behavior or a different model.
4. **Orchestration envelopes.** Routing and handoff messages (for example `{ action: 'delegate', to: 'researcher', task: '...' }`) should be Zod schemas too, validated before any agent dispatch. Model output envelopes can be discriminated unions (`z.discriminatedUnion`) as orchestration grows.
5. **Tool-call guardrails.** Tool calls currently pass through Ollama's `message.tool_calls` outside the chat JSON envelope. Future tool-using agents should validate tool names and arguments with Zod before execution and treat unknown tools/arguments as guardrail failures.
6. **Shared registry composition.** Create child registries that extend `defaultGuardrails` or register profiles from feature modules; avoid a global mutable singleton growing implicitly.
7. **Observability.** `turn:retry`, guardrail issues, and attempt counts are structured events; future agent run inspectors can subscribe to the same bus and display per-agent retries, failures, and token usage.

## Not Yet Implemented

- Additional agent profiles or an orchestration runtime.
- Tool-call argument validation and permission guardrails.
- Multimodal/image input validation.
- Per-attempt token totals across retries (the context bar reflects the final attempt; the retry line shows attempt count).
- Guardrail toggles/configuration beyond `AILINK_OUTPUT_RETRIES`.
