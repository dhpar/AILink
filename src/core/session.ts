import { spawn } from 'node:child_process';
import ollama, { type ChatResponse, type Message, type ToolCall } from 'ollama';
import { loadConfig, type HarnessConfig } from '../config.js';
import { ContextUsageTracker, createContextBudget, prepareMessages, sanitizeMessage, type ContextBudget } from '../model/context.js';
import { decideThink, OutputReserveController } from '../model/policy.js';
import { mergeToolCalls } from '../model/stream.js';
import { TokenEstimator } from '../model/tokens.js';
import { EventBus, type HarnessBus } from './events.js';
import type { ChatSnapshot, HarnessEvent, SessionPhase, ThinkMode, TokenUsage } from './types.js';

export interface ChatSessionDeps {
  config: HarnessConfig;
  bus: HarnessBus;
  client: Pick<typeof ollama, 'list' | 'pull' | 'chat' | 'generate'>;
  spawnServe: typeof spawn;
}

const OLLAMA_START_TIMEOUT_MS = 30_000;
const STARTUP_RETRY_ATTEMPTS = 3;

async function withRetry<T>(operation: () => Promise<T>, attempts = STARTUP_RETRY_ATTEMPTS, delayMs = 600): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
      }
    }
  }
  throw lastError;
}

async function waitForOllama(client: ChatSessionDeps['client'], timeoutMs = OLLAMA_START_TIMEOUT_MS): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await client.list();
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error('Ollama server did not become ready.');
}

export class ChatSession {
  readonly config: HarnessConfig;
  readonly bus: HarnessBus;
  private readonly client: ChatSessionDeps['client'];
  private readonly spawnServe: ChatSessionDeps['spawnServe'];
  private readonly baseBudget: ContextBudget;
  private readonly usage: ContextUsageTracker;
  private readonly reserveController: OutputReserveController;

  private messages: Message[] = [];
  private lastThinking = '';
  private lastThink = false;
  private thinkMode: ThinkMode = 'auto';
  private isLoading = false;
  private error: string | null = null;
  private phase: SessionPhase = 'starting';
  private startupStatus = 'Checking Ollama server...';
  private readyPromise: Promise<void> | null = null;

  constructor(deps: Partial<ChatSessionDeps> = {}) {
    this.config = deps.config ?? loadConfig();
    this.bus = deps.bus ?? new EventBus<HarnessEvent>();
    this.client = deps.client ?? ollama;
    this.spawnServe = deps.spawnServe ?? spawn;
    this.baseBudget = createContextBudget(
      this.config.numCtx,
      this.config.numPredict,
      this.config.contextMarginTokens,
    );
    this.usage = new ContextUsageTracker(
      this.baseBudget,
      new TokenEstimator(),
      this.config.numPredict,
    );
    this.reserveController = new OutputReserveController({
      min: this.config.minNumPredict,
      max: this.config.numPredict,
    });
  }

  /** Start Ollama, pull the model, and load it into GPU memory exactly once. */
  ensureReady(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = this.doEnsureReady();
    }
    return this.readyPromise;
  }

  private setProgress(phase: SessionPhase, status: string): void {
    this.phase = phase;
    this.startupStatus = status;
    this.bus.emit({ type: 'session:progress', phase, status });
    this.emitState();
  }

  private async doEnsureReady(): Promise<void> {
    try {
      this.setProgress('starting', 'Checking Ollama server...');

      try {
        await withRetry(() => this.client.list(), 2, 300);
      } catch {
        const child = this.spawnServe('ollama', ['serve'], {
          detached: true,
          stdio: 'ignore',
          shell: process.platform === 'win32',
        });
        child.unref();
        await waitForOllama(this.client);
      }

      const { models } = await this.client.list();
      const hasModel = models.some((m) => m.name === this.config.model || m.model === this.config.model);
      if (!hasModel) {
        this.setProgress('downloading', `Pulling ${this.config.model}...`);
        await withRetry(() => this.client.pull({ model: this.config.model }));
      }

      // Cold models are loaded into VRAM on first use; warm up here with the
      // same num_ctx cap as chat so the first user prompt never races a cold load.
      this.setProgress('warming', `Loading ${this.config.model} into GPU memory...`);
      await withRetry(() => this.client.generate({
        model: this.config.model,
        prompt: '',
        keep_alive: this.config.keepAlive,
        options: { num_ctx: this.baseBudget.numCtx },
      }));

      this.error = null;
      this.setProgress('ready', '');
      this.bus.emit({ type: 'session:ready', model: this.config.model, numCtx: this.config.numCtx });
    } catch (caught) {
      const reason = caught instanceof Error ? caught.message : String(caught);
      this.error = `Startup failed: ${reason}`;
      this.phase = 'error';
      this.startupStatus = this.error;
      this.bus.emit({ type: 'error', message: this.error });
      this.emitState();
    }
  }

  getSnapshot(): ChatSnapshot {
    return {
      messages: [...this.messages],
      isLoading: this.isLoading,
      error: this.error,
      phase: this.phase,
      startupStatus: this.startupStatus,
      thinkMode: this.thinkMode,
      lastThink: this.lastThink,
      lastThinking: this.lastThinking,
      usage: this.usage.getSnapshot(),
    };
  }

  setThinkMode(mode: ThinkMode = 'auto'): void {
    this.thinkMode = mode;
    this.emitState();
  }

  clear(): void {
    this.messages = [];
    this.lastThinking = '';
    this.lastThink = false;
    this.error = null;
    this.reserveController.reset();
    this.usage.reset();
    this.emitState();
  }

  private emitState(): void {
    this.bus.emit({ type: 'state:changed', snapshot: this.getSnapshot() });
  }

  async submit(prompt: string): Promise<void> {
    const decision = decideThink(prompt, {
      mode: this.thinkMode,
      configThink: this.config.think,
    });
    const trimmed = decision.prompt.trim();
    if (this.isLoading || !trimmed) return;

    await this.ensureReady();
    if (this.phase !== 'ready') return;

    this.isLoading = true;
    this.error = null;
    this.lastThinking = '';
    this.lastThink = decision.think;

    const nextMessages: Message[] = [
      ...this.messages.map(sanitizeMessage),
      { role: 'user', content: trimmed },
    ];
    this.messages = [
      ...nextMessages,
      { role: 'assistant', content: '', thinking: '' },
    ];
    this.emitState();
    this.bus.emit({ type: 'turn:start', messages: nextMessages });

    try {
      const turnBudget = createContextBudget(
        this.config.numCtx,
        this.reserveController.getReserve(),
        this.config.contextMarginTokens,
      );
      const preparation = prepareMessages(nextMessages, turnBudget, this.usage.estimator);
      this.usage.recordPreparation(preparation);

      const stream = await this.client.chat({
        model: this.config.model,
        messages: preparation.messages,
        stream: true,
        think: decision.think,
        keep_alive: this.config.keepAlive,
        options: {
          num_ctx: turnBudget.numCtx,
          num_predict: turnBudget.maxOutputTokens,
        },
      });

      let content = '';
      let thinking = '';
      let toolCalls: ToolCall[] = [];
      let finalResponse: ChatResponse | undefined;

      for await (const part of stream) {
        content += part.message?.content ?? '';
        thinking += part.message?.thinking ?? '';
        toolCalls = mergeToolCalls(toolCalls, part.message?.tool_calls ?? []);
        this.lastThinking = thinking;

        this.messages = [
          ...nextMessages,
          {
            role: 'assistant',
            content,
            thinking,
            ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
          },
        ];
        this.emitState();

        if (part.done) {
          finalResponse = part;
        }
      }

      if (finalResponse) {
        const tokenUsage = toTokenUsage(finalResponse);
        this.reserveController.recordCompletion(tokenUsage.completionTokens);
        this.usage.recordTurn(tokenUsage, preparation);
      }

      const committed = sanitizeMessage({
        role: 'assistant',
        content,
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      });
      this.messages = content || toolCalls.length
        ? [...nextMessages, committed]
        : nextMessages;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Unknown error';
      this.error = message;
      this.messages = nextMessages;
      this.bus.emit({ type: 'error', message });
    } finally {
      this.isLoading = false;
      this.emitState();
    }
  }
}

export function toTokenUsage(response: ChatResponse): TokenUsage {
  return {
    promptTokens: response.prompt_eval_count ?? 0,
    completionTokens: response.eval_count ?? 0,
    totalTokens: (response.prompt_eval_count ?? 0) + (response.eval_count ?? 0),
    loadDurationNs: response.load_duration ?? 0,
    promptEvalDurationNs: response.prompt_eval_duration ?? 0,
    evalDurationNs: response.eval_duration ?? 0,
    totalDurationNs: response.total_duration ?? 0,
  };
}

/** Shared session instance for the Ink app. */
export const session = new ChatSession();
