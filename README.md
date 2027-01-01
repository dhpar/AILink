# AILink

AILink is a personal, work-in-progress AI harness for local models. The goal is to surround a model with a practical harness layer by layer—adding tools, permissions, usage budgets, context management, guardrails, and task phases—so model runs are more capable, controlled, and observable.

> Status: **WIP / early prototype**. This is a personal project and the interface/architecture may change quickly.

## Vision

AILink is being built to provide a harness that can:

- Wrap a model (or multiple models) with configurable runtime controls.
- Provide tools and guardrails for safer, more useful execution.
- Manage context, including context usage visibility and compaction.
- Orchestrate agents and subagents, with visibility into:
  - how many agents/subagents a prompt spawned,
  - each agent's objective,
  - how long each agent has been running,
  - which agents need user input/attention.
- Track token usage with a token manager (token expenditure and token limits per tier).
- Expose train-of-thought / reasoning trace visibility where supported.

The project is intended primarily for **local models** (via Ollama).

## Current State

The current implementation is a minimal terminal chat TUI built with Ink + React. It connects to a local Ollama model and supports basic multi-turn chat in memory. Chat turns are protected by Zod guardrails: user prompts are checked against a schema and token budget, and model replies are requested and validated as structured JSON with configurable retries. The guardrail module is organized around named profiles so future multi-model / multi-agent orchestration can add per-agent schemas.

### Features (Implemented / Not Implemented)

| Feature | Status | Notes |
|---|---|---|
| Local Ollama chat (terminal TUI) | Implemented | Basic chat loop using the `ollama` Node.js client. |
| Multi-turn conversation (in-memory) | Implemented | Messages are kept for the current session only. |
| Markdown rendering for assistant responses | Implemented | Assistant output is rendered in a scrollable markdown viewport. |
| Basic run feedback | Implemented | Animated loading indicator (`useLoadingIndicator`) for model responses and startup/cold-load status (`BootScreen`). |
| Exit controls | Implemented | Use `:q` or `Ctrl+C` to exit. |
| Streaming responses | Implemented | Assistant output streams into the markdown reader as chunks arrive. |
| Configurable model selection | Implemented | Change `AILINK_MODEL` in `.env` (defaults to `gemma4:e2b-it-qat`); `ChatSession.setModel()` provides the runtime seam for in-app switching. |
| Configurable provider support (OpenAI, Anthropic, etc.) | Not implemented | Ollama/local-model workflow is the current focus. |
| Tool / function calling | Not implemented | No tool execution layer yet. |
| Permissions / approval controls | Not implemented | Planned harness capability. |
| Usage budgets | Partial | Hard `num_ctx` cap, adaptive `num_predict` reserve, and per-turn thinking control implemented; token expenditure limits per tier not yet. |
| Context management (usage tracking, compaction, etc.) | Partial | Token/context budget manager, real-count token estimator calibration, `num_ctx` cap, adaptive output reserve, history trimming and visual usage display implemented; semantic compaction/folding not yet. |
| Task phases | Not implemented | Planned harness capability. |
| Guardrails | Implemented | Zod schemas validate user input (non-empty, trimmed, within the prompt token budget) and structured model output (`{ "content": string }`). Model replies use Ollama structured outputs (`format` JSON Schema derived from Zod) with configurable validation retries. See [docs/guardrails.md](docs/guardrails.md). |
| Structured model output | Implemented | Chat responses are requested as JSON via Ollama `format`; the parsed `content` is rendered as markdown and stored in history. Partial JSON content streams live to the UI. |
| Agent/subagent orchestration | Not implemented | Planned harness capability. Guardrail profiles/registry and context hooks (`agentId`, `model`) provide the seam for per-agent schemas; see [docs/guardrails.md](docs/guardrails.md). |
| Agent run inspector (spawned agents, objectives, runtime, attention needed) | Not implemented | Planned harness capability. |
| Token manager (expenditure and per-tier limits) | Not implemented | Planned harness capability. |
| Train-of-thought / reasoning trace visibility | Partial | Thinking text is shown live in the side panel and kept out of message history; persisted per-turn traces not yet. |
| Session save/load / history persistence | Not implemented | Current session is not persisted. |
| Configurable settings (env/CLI/config file) | Partial | `.env` file and environment variables implemented (`AILINK_MODEL`, `OLLAMA_HOST`, `AILINK_NUM_CTX`, `AILINK_NUM_PREDICT`, `AILINK_NUM_PREDICT_MIN`, `AILINK_KEEP_ALIVE`, `AILINK_THINK`, `AILINK_OUTPUT_RETRIES`); in-app model picker, CLI/config file not yet. |

## Requirements

- [Node.js](https://nodejs.org/) (recommended: recent LTS)
- [Ollama](https://ollama.com/) installed and running locally
- A local Ollama model pulled on your machine

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Pull a local model (Ollama)**

   ```bash
   ollama pull gemma4:e2b-it-qat
   ```

3. **Choose the model in `.env`**

   Copy `.env.example` to `.env` if needed, then change `AILINK_MODEL` to any pulled Ollama model tag. To swap models later, edit that line and restart AILink (or use `ChatSession.setModel()` from code to switch without restarting). Real environment variables override `.env`.

4. **Run AILink (development mode)**

   ```bash
   npm run dev
   ```

## Usage

- Type a prompt and press **Enter** to send it.
- Prefix a single prompt with `/think` or `/nothink` to override thinking for that turn (the directive is stripped before sending to the model).
- Type `:think`, `:nothink`, or `:auto` and press **Enter** to set the session thinking mode (`auto` enables thinking for longer/complex prompts and disables it for short simple ones; `AILINK_THINK=false` remains a hard ceiling).
- Type `:clear` and press **Enter** to clear conversation history, token usage, calibration, and the adaptive output reserve.
- Type `:q` and press **Enter** to quit.
- Press **Ctrl+C** to quit.
- Every prompt (the live input and each prompt kept in history) shows two meter bars: estimated tokens (`~used/budget tok`) and characters (`used/budget chars`). The character budget is derived from the same token budget with the calibrated estimator. The live input updates as you type, and its border/bar turns yellow near the limit and red when over budget. Over-budget or invalid prompts are not sent; the error appears above the input and the prompt stays available for editing.
- Every assistant response also shows token and character meters against the output reserve (`num_predict`), updating while streaming. Character limits are equivalent limits derived from the token budget, not a separate model limit.
- After a model reply fails schema validation through all retries, the error is shown, the failed turn is removed from history, and the original prompt is placed back into the input box for editing and resubmission.

The app starts a local terminal chat session and sends your messages to the configured Ollama model. Startup shows an animated loading status while it starts Ollama (if needed), pulls a missing model, and warms the model into GPU memory with the same `num_ctx` cap used for chat. This cold-load warmup (with retries) prevents the first prompt from failing while Ollama is still loading the model.

AILink renders into the terminal's alternate screen so the layout always fits the current viewport. A full-height right sidebar (like the opencode TUI) displays the active model, `num_ctx`, and the context meter from the top row to the bottom row. The header, active input box, and sidebar stay fixed on screen while chat history scrolls inside the bounded chat column between them. Chat history auto-follows new turns and stays pinned to the newest message; scrolling up pauses following until you press `End` or start a new turn.

Chat scroll keys: `Up`/`Down` one line, `PageUp`/`PageDown` one page, `Home` oldest, `End` newest. When the history overflows, `▲ older messages` / `▼ newer messages` indicators show which direction has more content.

## Configuration (Current)

Configuration is loaded from `.env` in the project root (see `.env.example`). Change `AILINK_MODEL` there to swap models; shell/VS Code environment variables take precedence over `.env`.

| Variable | Default | Description |
|---|---|---|
| `AILINK_MODEL` | `gemma4:e2b-it-qat` | Ollama model tag to use. |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Optional Ollama server URL; useful for a remote server or the CI fake Ollama. |
| `AILINK_NUM_CTX` | `4096` | Hard context window cap (`options.num_ctx`), capped at `8192` to protect 6GB VRAM. |
| `AILINK_NUM_PREDICT` | `min(1024, numCtx * 0.25)` | Ceiling for generated tokens per turn (`options.num_predict`). The actual reserve adapts downward from real `eval_count` values. |
| `AILINK_NUM_PREDICT_MIN` | `128` | Lower bound for the adaptive output reserve. |
| `AILINK_KEEP_ALIVE` | `10m` | Ollama `keep_alive` duration. |
| `AILINK_THINK` | `true` | Global ceiling for thinking mode; set to `false` or `0` to disable it entirely. |
| `AILINK_OUTPUT_RETRIES` | `1` | Retries after a model reply fails JSON/Zod output validation (clamped to `0..3`; `0` disables retries). |

### Guardrails (Zod)

Guardrails live in `src/guardrails/` and are built on [Zod](https://zod.dev/):

- **Input:** `ChatUserInputSchema` requires a non-empty trimmed `{ prompt }`. A context-aware check rejects prompts whose estimated token cost exceeds the current input-token budget. Validation runs after TUI commands and per-turn `/think` / `/nothink` directives are handled. Rejected prompts are not sent and are restored to the input box with an `Input guardrail: ...` error.
- **Output:** chat replies are requested as JSON matching `ChatModelOutputSchema` (`{ "content": string }`, strict). The JSON Schema passed to Ollama's `format` option is derived from the Zod schema via `z.toJSONSchema()`. The markdown `content` is extracted incrementally while streaming, rendered in the TUI, and stored in history (thinking stays out of history).
- **Retries:** if the final reply is invalid JSON or fails Zod validation, AILink retries with a corrective system message describing the validation issues. The UI shows progress: the loading label becomes `Retrying 1/1`, the thinking side panel shows attempt and retry meter bars (`attempt X/Y`, `retry R/M`), and the context sidebar shows a retry bar for the latest turn. A `turn:retry` event is emitted on the session bus. If all attempts fail, the turn is rolled back from history, an `Output guardrail rejected...` error is shown, and the original prompt is restored in the input box.
- **Prompt and response meters:** every prompt (active input and history) shows estimated tokens (`~N/budget tok`) and characters (`N/budget chars`) against the current input budget; every assistant response shows estimated tokens against the output reserve and exact characters against its derived character limit. The active input updates live using the calibrated token estimator (with `/think` directives stripped). Bars turn yellow at 75%, red at 90% or over budget.

See [docs/guardrails.md](docs/guardrails.md) for schemas, failure behavior, and the multi-agent extension plan.

The context budget manager reserves output and framing tokens, drops the oldest turns first while always keeping the current user prompt and system messages, and truncates oversized messages.

Two adaptive mechanisms tighten the budget as the session runs:

- **Calibrated token estimator**: starts conservatively at 3.5 chars/token, then compares consecutive prompts that share a prefix against Ollama's real `prompt_eval_count`. Because fixed chat-template framing cancels out in the difference, the marginal chars/token ratio can be learned without knowing the template's exact overhead. The calibrated ratio is shown in the context bar and used for all subsequent trimming.
- **Adaptive `num_predict`**: starts at the `AILINK_NUM_PREDICT` ceiling (1024 by default) until the first real `eval_count` arrives, then reserves `clamp(ceil(EWMA(eval_count) * 1.5 + 64), min, max)` for the next reply. Short replies give more of `num_ctx` back to history; long replies expand the reserve. Thinking and non-thinking turns track separate EWMA values, with a 512-token floor (capped at max) for thinking turns so short plain replies cannot starve the reasoning tokens included in `eval_count`.

Thinking text is kept out of message history but shown in the side panel.

If Ollama stops a reply with `done_reason=length` (truncated by `num_predict`), the guardrail reports the truncation explicitly and expands `num_predict` for the retry instead of repeating the same doomed request.

### Reading the context bar

`num_ctx` is the **total** context window for a single request: message history + chat-template framing + generated reply (including thinking). That budget is split as:

```text
history max (inputBudget) + reply max (num_predict) + framing margin = num_ctx (cap)
```

With the defaults: `2944 + 1024 + 128 = 4096`. The history cap is therefore smaller than `num_ctx` on purpose—the remaining space is reserved so the model always has room to reply without overflowing the window. "budget in / out" in the bar refers to those two reserved portions.

The context panel sits in a full-viewport-height right sidebar beside the chat, along with the active model name and `num_ctx`; because the app is constrained to the terminal height and only the chat history scrolls, the sidebar stays visible no matter how long the conversation gets. The bar itself shows (with a matching color-coded legend printed below it in the TUI):

- `█` green — last turn's prompt tokens (`prompt_eval_count`, actual)
- `▓` cyan — last turn's reply tokens (`eval_count`, including thinking)
- `▒` yellow — reply reserve held for the next turn (`num_predict`)
- `░` dim — unused capacity

The percentage is `(last prompt + last reply) / num_ctx` for the most recent turn. Because real token counts only arrive after Ollama responds, history trimming uses a calibrated character-to-token estimate; the context bar also displays the active thinking mode, whether thinking was used on the last turn, the current estimator value, and a guardrail retry meter bar (`retry used/max`) for the latest turn.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Run the TUI in development mode (`tsx src/index.tsx`). |
| `npm run build` | Compile TypeScript to `dist/`. |
| `npm run start` | Run the compiled app (`node dist/index.js`). |
| `npm run typecheck` | Type-check the project without emitting files. |
| `npm run typecheck:tests` | Type-check `src/` and `tests/` together. |
| `npm test` | Run unit, security-focused, integration, and TUI render tests. |
| `npm run test:unit` | Unit/render tests only. |
| `npm run test:integration` | HTTP integration tests against the fake Ollama server. |
| `npm run test:e2e` | Agent TUI e2e over a real PTY (Linux/macOS; needs `script` and `stty`). |
| `npm run test:coverage` | Unit + integration tests with line/branch/function coverage thresholds. |
| `npm run test:security` | `npm audit`, secret scan, and Semgrep custom rules. |
| `npm run test:ci` | Typecheck, build, coverage, and security gate. |
| `npm run preview` | Generate `artifacts/pr-preview/` (dist tarball, TUI transcript/HTML, manifest). |

## CI (GitHub Actions)

`.github/workflows/pr.yml` runs on every PR over **two self-hosted Linux VMs** in parallel:

- **`ci-fast`** — typecheck (app + tests), build, unit + integration tests with coverage thresholds, and the security gate (`npm audit --audit-level=high`, tracked-file secret scan, and Semgrep via `.github/semgrep.yml`). Uploads `coverage-*` as a workflow artifact.
- **`ci-e2e`** — builds `dist/` and drives the real TUI through a PTY (`tests/e2e/tui.test.mjs`) against a seeded fake Ollama server, then generates the preview-deploy artifact (`dist.tar.gz`, sanitized `tui-preview.txt` / `tui-preview.html`, `manifest.json`).

Both jobs use `OLLAMA_HOST` to point `ChatSession` at `FakeOllamaServer`, so CI needs no GPU, Ollama daemon, model download, Docker, CodeQL, or extra npm dependencies. Seed data lives in `tests/helpers/fixtures.ts` and is shared by integration tests, e2e tests, and the preview generator. Runner labels (`ci-fast`, `ci-e2e`), Semgrep installation, and isolation notes are in [.github/runner-setup.md](.github/runner-setup.md).

## Debugging in VS Code

`.vscode/launch.json` launches the app under the Node debugger with `--import tsx` and source maps, so breakpoints in `src/*.ts` / `src/*.tsx` (for example `ChatSession.submit` in `src/core/session.ts` or `validateStructuredOutput` in `src/guardrails/registry.ts`) are hit directly in the TypeScript source. Choose **Debug TUI (TypeScript source)** and press F5; the TUI runs in the integrated terminal because Ink needs a TTY. Ollama is started automatically by the session if it is not already running, or you can run the **Ollama Serve** task first. **Debug Current Test File** attaches the debugger to the currently open test file.

## Project Structure

```text
.
├── src/
│   ├── index.tsx                 # App entry point / startup bootstrap
│   ├── App.tsx                   # Boot switch + full-viewport chat/full-height sidebar layout
│   ├── config.ts                 # .env / environment-driven model and context config
│   ├── env.ts                    # .env parser and loader (real env vars win)
│   ├── core/
│   │   ├── events.ts             # Typed event bus
│   │   ├── session.ts            # Headless chat session / Ollama streaming / guardrail retries
│   │   └── types.ts              # Snapshot, token usage and event types
│   ├── guardrails/
│   │   ├── chat.ts               # Chat input/output Zod schemas + partial JSON extraction
│   │   ├── index.ts              # Default registry + public exports
│   │   ├── registry.ts           # GuardrailRegistry, validation + Zod->JSON Schema helpers
│   │   └── types.ts              # GuardrailProfile / context / issue types
│   ├── model/
│   │   ├── context.ts            # Token/context budget manager + usage tracker
│   │   ├── policy.ts             # Per-turn think decision + adaptive output reserve
│   │   ├── stream.ts             # Streamed tool-call merging
│   │   └── tokens.ts             # Calibrated token estimator
│   ├── CustomHooks/
│   │   ├── useLoadingIndicator.ts # Reusable animated loading text hook
│   │   └── useModel.ts           # Single keyboard handler + session subscription
│   ├── components/
│   │   ├── BootScreen.tsx        # Startup / cold-load status screen
│   │   ├── ChatViewport.tsx      # Bounded auto-following chat history scroller
│   │   ├── ContextBar.tsx        # Visual context budget ("vitality") bar
│   │   ├── MeterBar.tsx          # Shared segmented block meter (context, tokens, attempts, retries)
│   │   ├── MetricMeter.tsx       # Labeled single meter (bar + value/limit + unit)
│   │   ├── Header.tsx            # Chat-column centered title + shortcut bars
│   │   ├── MessageRow.tsx        # Single completed turn with token/character meters
│   │   ├── ModelOutput.tsx       # Assistant response panel (meters, markdown, thinking side)
│   │   ├── Reader.tsx            # Markdown response reader/viewport
│   │   ├── UserInput.tsx         # Presentational input box
│   │   └── Pannels/
│   │       ├── Main.tsx          # Scrolling chat column + pinned input
│   │       ├── Sidebar.tsx       # Full-height right sidebar (model + context meter)
│   │       └── Side.tsx          # Thinking / tool-call side panel
│   └── tools/
│       └── getOSProcessTree.ts
├── docs/
│   ├── guardrails.md         # Guardrail behavior + multi-model/agent extension plan
│   └── inspiration/          # UI/reference inspiration assets
├── tests/
│   ├── helpers/              # Seed fixtures, fake Ollama HTTP server, mocks, PTY driver
│   ├── integration/          # ChatSession over real HTTP against FakeOllamaServer
│   ├── e2e/                  # Agent TUI e2e through a real PTY
│   └── *.test.*              # Unit, security/regression, and TUI render tests
├── scripts/
│   ├── security-check.mjs    # npm audit + secret scan + Semgrep gate
│   └── preview.mjs           # PR preview-deploy artifact generator
├── .github/
│   ├── workflows/pr.yml      # Two-VM PR CI workflow
│   ├── semgrep.yml           # Custom static-analysis rules
│   └── runner-setup.md       # Self-hosted runner setup
├── package.json
├── tsconfig.json
└── tsconfig.tests.json
```

## Roadmap (High-Level)

The next steps for AILink are to evolve from a basic chat TUI into a fuller AI harness, including:

- configurable model/runtime settings
- streaming responses
- tool execution and permissions
- context and token management (including compaction/budgets)
- additional guardrail profiles (tool-call/permission validation) and task-phase control
- agent/subagent orchestration and observability built on the guardrail profile registry
- session persistence

## License

MIT

## Author

DHP
