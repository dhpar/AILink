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
| Basic run feedback | Implemented | Simple loading spinner while waiting for a model response. |
| Exit controls | Implemented | Use `:q` or `Ctrl+C` to exit. |
| Streaming responses | Implemented | Assistant output streams into the markdown reader as chunks arrive. |
| Configurable model selection | Not implemented | Model is currently hardcoded to `gemma4:e2b-it-qat` in `src/index.tsx`. |
| Configurable provider support (OpenAI, Anthropic, etc.) | Not implemented | Ollama/local-model workflow is the current focus. |
| Tool / function calling | Not implemented | No tool execution layer yet. |
| Permissions / approval controls | Not implemented | Planned harness capability. |
| Usage budgets | Not implemented | Planned harness capability. |
| Context management (usage tracking, compaction, etc.) | Not implemented | Planned harness capability. |
| Task phases | Not implemented | Planned harness capability. |
| Guardrails | Not implemented | Planned harness capability. |
| Agent/subagent orchestration | Not implemented | Planned harness capability. |
| Agent run inspector (spawned agents, objectives, runtime, attention needed) | Not implemented | Planned harness capability. |
| Token manager (expenditure and per-tier limits) | Not implemented | Planned harness capability. |
| Train-of-thought / reasoning trace visibility | Not implemented | Planned harness capability. |
| Session save/load / history persistence | Not implemented | Current session is not persisted. |
| Configurable settings (env/CLI/config file) | Not implemented | Configuration is currently code-level only. |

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
- Type `:q` and press **Enter** to quit.
- Press **Ctrl+C** to quit.

The app starts a local terminal chat session and sends your messages to the configured Ollama model.

## Configuration (Current)

Configuration is minimal at the moment:

- **Model**: hardcoded in `src/index.tsx` as `gemma4:e2b-it-qat`.
- **Provider/runtime**: local Ollama via the `ollama` package.

To try a different local model right now, change the `MODEL` constant in `src/index.tsx` and make sure the model is pulled in Ollama.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Run the TUI in development mode (`tsx src/index.tsx`). |
| `npm run build` | Compile TypeScript to `dist/`. |
| `npm run start` | Run the compiled app (`node dist/index.js`). |
| `npm run typecheck` | Type-check the project without emitting files. |

## Project Structure

```text
.
├── src/
│   ├── index.tsx            # App entry point / chat loop / Ollama integration
│   ├── UserInput.tsx        # User input UI component
│   ├── Reader.tsx           # Markdown response reader/viewport
│   ├── assets/
│   │   └── spinner.ts       # Console loading spinner helper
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
