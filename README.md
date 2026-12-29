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

The current implementation is a minimal terminal chat TUI built with Ink + React. It connects to a local Ollama model and supports basic multi-turn chat in memory.

### Features (Implemented / Not Implemented)

| Feature | Status | Notes |
|---|---|---|
| Local Ollama chat (terminal TUI) | Implemented | Basic chat loop using the `ollama` Node.js client. |
| Multi-turn conversation (in-memory) | Implemented | Messages are kept for the current session only. |
| Markdown rendering for assistant responses | Implemented | Assistant output is rendered in a scrollable markdown viewport. |
| Basic run feedback | Implemented | Animated loading indicator (`useLoadingIndicator`) for model responses and startup/cold-load status (`BootScreen`). |
| Exit controls | Implemented | Use `:q` or `Ctrl+C` to exit. |
| Streaming responses | Implemented | Assistant output streams into the markdown reader as chunks arrive. |
| Configurable model selection | Implemented | Set `AILINK_MODEL` (defaults to `gemma4:e2b-it-qat`). |
| Configurable provider support (OpenAI, Anthropic, etc.) | Not implemented | Ollama/local-model workflow is the current focus. |
| Tool / function calling | Not implemented | No tool execution layer yet. |
| Permissions / approval controls | Not implemented | Planned harness capability. |
| Usage budgets | Partial | Hard `num_ctx` cap, adaptive `num_predict` reserve, and per-turn thinking control implemented; token expenditure limits per tier not yet. |
| Context management (usage tracking, compaction, etc.) | Partial | Token/context budget manager, real-count token estimator calibration, `num_ctx` cap, adaptive output reserve, history trimming and visual usage display implemented; semantic compaction/folding not yet. |
| Task phases | Not implemented | Planned harness capability. |
| Guardrails | Not implemented | Planned harness capability. |
| Agent/subagent orchestration | Not implemented | Planned harness capability. |
| Agent run inspector (spawned agents, objectives, runtime, attention needed) | Not implemented | Planned harness capability. |
| Token manager (expenditure and per-tier limits) | Not implemented | Planned harness capability. |
| Train-of-thought / reasoning trace visibility | Partial | Thinking text is shown live in the side panel and kept out of message history; persisted per-turn traces not yet. |
| Session save/load / history persistence | Not implemented | Current session is not persisted. |
| Configurable settings (env/CLI/config file) | Partial | Environment variables implemented (`AILINK_MODEL`, `AILINK_NUM_CTX`, `AILINK_NUM_PREDICT`, `AILINK_KEEP_ALIVE`, `AILINK_THINK`); CLI/config file not yet. |

## Requirements

- [Node.js](https://nodejs.org/) (recommended: recent LTS)
- [Ollama](https://ollama.com/) installed and running locally
- A local Ollama model pulled on your machine

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Pull the default local model (Ollama)**

   ```bash
   ollama pull gemma4:e2b-it-qat
   ```

3. **Run AILink (development mode)**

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

The app starts a local terminal chat session and sends your messages to the configured Ollama model. Startup shows an animated loading status while it starts Ollama (if needed), pulls a missing model, and warms the model into GPU memory with the same `num_ctx` cap used for chat. This cold-load warmup (with retries) prevents the first prompt from failing while Ollama is still loading the model.

Completed turns are printed once into terminal scrollback via Ink `<Static>`, so scrolling up shows each prompt/response pair once instead of a repeatedly redrawn input panel.

## Configuration (Current)

Configuration is via environment variables (or a `.env`-style setup in your shell):

| Variable | Default | Description |
|---|---|---|
| `AILINK_MODEL` | `gemma4:e2b-it-qat` | Ollama model tag to use. |
| `AILINK_NUM_CTX` | `4096` | Hard context window cap (`options.num_ctx`), capped at `8192` to protect 6GB VRAM. |
| `AILINK_NUM_PREDICT` | `min(1024, numCtx * 0.25)` | Ceiling for generated tokens per turn (`options.num_predict`). The actual reserve adapts downward from real `eval_count` values. |
| `AILINK_NUM_PREDICT_MIN` | `128` | Lower bound for the adaptive output reserve. |
| `AILINK_KEEP_ALIVE` | `10m` | Ollama `keep_alive` duration. |
| `AILINK_THINK` | `true` | Global ceiling for thinking mode; set to `false` or `0` to disable it entirely. |

The context budget manager reserves output and framing tokens, drops the oldest turns first while always keeping the current user prompt and system messages, and truncates oversized messages.

Two adaptive mechanisms tighten the budget as the session runs:

- **Calibrated token estimator**: starts conservatively at 3.5 chars/token, then compares consecutive prompts that share a prefix against Ollama's real `prompt_eval_count`. Because fixed chat-template framing cancels out in the difference, the marginal chars/token ratio can be learned without knowing the template's exact overhead. The calibrated ratio is shown in the context bar and used for all subsequent trimming.
- **Adaptive `num_predict`**: starts at the `AILINK_NUM_PREDICT` ceiling (1024 by default) until the first real `eval_count` arrives, then reserves `clamp(ceil(EWMA(eval_count) * 1.5 + 64), min, max)` for the next reply. Short replies give more of `num_ctx` back to history; long replies expand the reserve. Thinking tokens are included in `eval_count`, so long reasoning automatically gets headroom too.

Thinking text is kept out of message history but shown in the side panel.

### Reading the context bar

`num_ctx` is the **total** context window for a single request: message history + chat-template framing + generated reply (including thinking). That budget is split as:

```text
history max (inputBudget) + reply max (num_predict) + framing margin = num_ctx (cap)
```

With the defaults: `2944 + 1024 + 128 = 4096`. The history cap is therefore smaller than `num_ctx` on purpose—the remaining space is reserved so the model always has room to reply without overflowing the window. "budget in / out" in the bar refers to those two reserved portions.

The context panel sits in a persistent right-hand sidebar beside the chat. The bar itself shows (with a matching color-coded legend printed below it in the TUI):

- `█` green — last turn's prompt tokens (`prompt_eval_count`, actual)
- `▓` cyan — last turn's reply tokens (`eval_count`, including thinking)
- `▒` yellow — reply reserve held for the next turn (`num_predict`)
- `░` dim — unused capacity

The percentage is `(last prompt + last reply) / num_ctx` for the most recent turn. Because real token counts only arrive after Ollama responds, history trimming uses a calibrated character-to-token estimate; the context bar also displays the active thinking mode, whether thinking was used on the last turn, and the current estimator value.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Run the TUI in development mode (`tsx src/index.tsx`). |
| `npm run build` | Compile TypeScript to `dist/`. |
| `npm run start` | Run the compiled app (`node dist/index.js`). |
| `npm run typecheck` | Type-check the project without emitting files. |
| `npm test` | Run unit and TUI render tests. |

## Project Structure

```text
.
├── src/
│   ├── index.tsx                 # App entry point / startup bootstrap
│   ├── App.tsx                   # Boot switch + full-width <Static> header
│   ├── config.ts                 # Environment-driven model and context config
│   ├── core/
│   │   ├── events.ts             # Typed event bus
│   │   ├── session.ts            # Headless chat session / Ollama streaming
│   │   └── types.ts              # Snapshot, token usage and event types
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
│   │   ├── ContextBar.tsx        # Visual context budget ("vitality") bar
│   │   ├── Header.tsx            # Full-width centered title + shortcut bars
│   │   ├── MessageRow.tsx        # Single completed turn in scrollback
│   │   ├── ModelOutput.tsx       # Assistant response panel
│   │   ├── Reader.tsx            # Markdown response reader/viewport
│   │   ├── UserInput.tsx         # Presentational input box
│   │   └── Pannels/
│   │       ├── Main.tsx          # Chat column + right-hand context sidebar
│   │       └── Side.tsx          # Thinking / tool-call side panel
│   └── tools/
│       └── getOSProcessTree.ts
├── docs/
│   └── inspiration/         # UI/reference inspiration assets
├── package.json
└── tsconfig.json
```

## Roadmap (High-Level)

The next steps for AILink are to evolve from a basic chat TUI into a fuller AI harness, including:

- configurable model/runtime settings
- streaming responses
- tool execution and permissions
- context and token management (including compaction/budgets)
- guardrails and task-phase control
- agent/subagent orchestration and observability
- session persistence

## License

MIT

## Author

DHP
