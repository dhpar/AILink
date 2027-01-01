import { spawn } from 'node:child_process';
import ollama, { Ollama, type ChatResponse, type Message, type ToolCall } from 'ollama';
import { loadConfig, type HarnessConfig } from '../config.js';
import {
  CHAT_PROFILE,
  type ChatModelOutput,
  type ChatUserInput,
  defaultGuardrails,
  estimateChatPromptTokens,
  extractPartialChatContent,
  formatGuardrailIssues,
  type GuardrailProfile,
  type GuardrailRegistry,
  toOutputJsonSchema,
  validateGuardrailInput,
  validateStructuredOutput,
} from '../guardrails/index.js';
import { ContextUsageTracker, createContextBudget, prepareMessages, sanitizeMessage, type ContextBudget } from '../model/context.js';
import { decideThink, OutputReserveController } from '../model/policy.js';
import { mergeToolCalls } from '../model/stream.js';
import { MESSAGE_OVERHEAD_TOKENS, TokenEstimator } from '../model/tokens.js';
import { EventBus, type HarnessBus } from './events.js';
import type { ChatSnapshot, HarnessEvent, InputDraft, SessionPhase, ThinkMode, TokenUsage } from './types.js';

export interface ChatSessionDeps {
  config: HarnessConfig;
  bus: HarnessBus;
  client: Pick<typeof ollama, 'list' | 'pull' | 'chat' | 'generate'>;
  spawnServe: typeof spawn;
  /** Registry of guardrail profiles; defaults to the built-in chat profile. */
  guardrails: GuardrailRegistry;
  /** Profile name used for this chat session (defaults to `chat`). */
  profile: string;
}

const OLLAMA_START_TIMEOUT_MS = 30_000;
const STARTUP_RETRY_ATTEMPTS = 3;

class OutputGuardrailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OutputGuardrailError';
  }
}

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
  config: HarnessConfig;
  readonly bus: HarnessBus;
  private readonly client: ChatSessionDeps['client'];
  private readonly spawnServe: ChatSessionDeps['spawnServe'];
  private readonly baseBudget: ContextBudget;
  private readonly usage: ContextUsageTracker;
  private readonly reserveController: OutputReserveController;
  private readonly guardrails: GuardrailRegistry;
  private readonly profileName: string;
  private readonly profile: GuardrailProfile<ChatUserInput, ChatModelOutput>;
  private readonly outputJsonSchema: Record<string, unknown>;

  private messages: Message[] = [];
  private lastThinking = '';
  private lastThink = false;
  private thinkMode: ThinkMode = 'auto';
  private isLoading = false;
  private error: string | null = null;
  private phase: SessionPhase = 'starting';
  private startupStatus = 'Checking Ollama server...';
  private readyPromise: Promise<void> | null = null;
  private attempt = 1;
  private retriesUsed = 0;
  private inputDraft: InputDraft | null = null;
  private inputDraftSeq = 0;

  constructor(deps: Partial<ChatSessionDeps> = {}) {
    this.config = deps.config ?? loadConfig();
    this.bus = deps.bus ?? new EventBus<HarnessEvent>();
    this.client = deps.client ?? (this.config.host ? new Ollama({ host: this.config.host }) : ollama);
    this.spawnServe = deps.spawnServe ?? spawn;
    this.guardrails = deps.guardrails ?? defaultGuardrails;
    this.profileName = deps.profile ?? CHAT_PROFILE;
    this.profile = this.guardrails.get<ChatUserInput, ChatModelOutput>(this.profileName);
    this.outputJsonSchema = toOutputJsonSchema(this.profile);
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

  /** Active Ollama model tag; use `setModel` to swap it. */
  getModel(): string {
    return this.config.model;
  }

  /**
   * Swap the active model at runtime. The next turn re-runs `ensureReady()`
   * (pull/warm-up) for the new model. This is the seam for a future in-app
   * model picker / `:model` command.
   */
  setModel(model: string): void {
    const trimmed = model.trim();
    if (!trimmed) return;
    if (trimmed === this.config.model) return;
    this.config = { ...this.config, model: trimmed };
    this.readyPromise = null;
    this.emitState();
  }

  getSnapshot(): ChatSnapshot {
    return {
      model: this.config.model,
      numCtx: this.config.numCtx,
      messages: [...this.messages],
      isLoading: this.isLoading,
      error: this.error,
      phase: this.phase,
      startupStatus: this.startupStatus,
      thinkMode: this.thinkMode,
      lastThink: this.lastThink,
      lastThinking: this.lastThinking,
      usage: this.usage.getSnapshot(),
      attempt: this.attempt,
      retriesUsed: this.retriesUsed,
      maxRetries: this.config.outputRetries,
      inputDraft: this.inputDraft ? { ...this.inputDraft } : null,
    };
  }

  setThinkMode(mode: ThinkMode): void {
    this.thinkMode = mode;
    this.emitState();
  }

  clear(): void {
    this.messages = [];
    this.lastThinking = '';
    this.lastThink = false;
    this.error = null;
    this.attempt = 1;
    this.retriesUsed = 0;
    this.inputDraft = null;
    this.reserveController.reset();
    this.usage.reset();
    this.emitState();
  }

  private emitState(): void {
    this.bus.emit({ type: 'state:changed', snapshot: this.getSnapshot() });
  }

  private restoreInputDraft(text: string): void {
    this.inputDraft = { text, seq: ++this.inputDraftSeq };
  }

  /** Token budget currently available to a user prompt for the next turn. */
  getPromptBudgetTokens(input?: string): number {
    const think = input === undefined
      ? false
      : decideThink(input, { mode: this.thinkMode, configThink: this.config.think }).think;
    const budget = createContextBudget(
      this.config.numCtx,
      this.reserveController.getReserve(think),
      this.config.contextMarginTokens,
    );
    return budget.maxInputTokens;
  }

  /**
   * Live estimate for the input box: strips per-turn `/think` / `/nothink`
   * directives the same way `submit` does, so the TUI count matches what will
   * actually be sent to the model.
   */
  estimatePromptTokens(input: string): number {
    const decision = decideThink(input, { mode: this.thinkMode, configThink: this.config.think });
    const trimmed = decision.prompt.trim();
    if (!trimmed) return 0;
    return estimateChatPromptTokens(trimmed, this.usage.estimator);
  }

  /** Effective prompt characters after stripping `/think` / `/nothink` and trimming. */
  estimatePromptChars(input: string): number {
    const decision = decideThink(input, { mode: this.thinkMode, configThink: this.config.think });
    return decision.prompt.trim().length;
  }

  /**
   * Estimated tokens (text, tool calls, message overhead) and exact content
   * characters for any message; used by the per-message UI meters.
   */
  measureMessage(
    message: Pick<Message, 'role' | 'content' | 'tool_calls' | 'images'>,
  ): { tokens: number; chars: number } {
    const content = message.content ?? '';
    return {
      tokens: this.usage.estimator.estimateMessageTokens({
        role: message.role,
        content,
        ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}),
        ...(message.images?.length ? { images: message.images } : {}),
      }),
      chars: content.length,
    };
  }

  /** Maximum characters that fit a token budget for one message (using the calibrated estimator). */
  getCharLimitForTokens(tokens: number): number {
    const usableTokens = Math.max(0, Math.floor(tokens) - MESSAGE_OVERHEAD_TOKENS);
    return this.usage.estimator.charsForTokens(usableTokens);
  }

  async submit(prompt: string): Promise<void> {
    if (this.isLoading) return;
    const decision = decideThink(prompt, {
      mode: this.thinkMode,
      configThink: this.config.think,
    });
    const trimmed = decision.prompt.trim();
    if (!trimmed) return;

    const inputResult = validateGuardrailInput(
      this.profile,
      { prompt: trimmed },
      {
        profile: this.profile.name,
        estimator: this.usage.estimator,
        maxInputTokens: this.getPromptBudgetTokens(prompt),
        model: this.config.model,
      },
    );
    if (!inputResult.success) {
      const message = `Input guardrail: ${formatGuardrailIssues(inputResult.issues)}`;
      this.error = message;
      this.restoreInputDraft(prompt);
      this.bus.emit({ type: 'error', message });
      this.emitState();
      return;
    }
    const userPrompt = inputResult.data.prompt;

    await this.ensureReady();
    if (this.phase !== 'ready') return;

    const previousMessages = this.messages;
    const previousLastThinking = this.lastThinking;
    this.isLoading = true;
    this.error = null;
    this.lastThinking = '';
    this.lastThink = decision.think;
    this.attempt = 1;
    this.retriesUsed = 0;
    this.inputDraft = null;

    const nextMessages: Message[] = [
      ...previousMessages.map(sanitizeMessage),
      { role: 'user', content: userPrompt },
    ];
    this.messages = [
      ...nextMessages,
      { role: 'assistant', content: '', thinking: '' },
    ];
    this.emitState();
    this.bus.emit({ type: 'turn:start', messages: nextMessages });

    try {
      let turnBudget = createContextBudget(
        this.config.numCtx,
        this.reserveController.getReserve(decision.think),
        this.config.contextMarginTokens,
      );
      let preparation = prepareMessages(nextMessages, turnBudget, this.usage.estimator);
      this.usage.recordPreparation(preparation);

      const maxAttempts = this.config.outputRetries + 1;
      let finalContent: string | undefined;
      let finalToolCalls: ToolCall[] = [];

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        this.attempt = attempt;
        this.retriesUsed = attempt - 1;
        this.lastThinking = '';
        if (attempt > 1) {
          this.messages = [...nextMessages, { role: 'assistant', content: '', thinking: '' }];
        }
        this.emitState();

        const stream = await this.client.chat({
          model: this.config.model,
          messages: preparation.messages,
          stream: true,
          think: decision.think,
          format: this.outputJsonSchema,
          keep_alive: this.config.keepAlive,
          options: {
            num_ctx: turnBudget.numCtx,
            num_predict: turnBudget.maxOutputTokens,
          },
        });

        let rawContent = '';
        let thinking = '';
        let toolCalls: ToolCall[] = [];
        let finalResponse: ChatResponse | undefined;

        for await (const part of stream) {
          rawContent += part.message?.content ?? '';
          thinking += part.message?.thinking ?? '';
          toolCalls = mergeToolCalls(toolCalls, part.message?.tool_calls ?? []);
          this.lastThinking = thinking;

          const partialContent = extractPartialChatContent(rawContent);
          this.messages = [
            ...nextMessages,
            {
              role: 'assistant',
              content: partialContent,
              thinking,
              ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
            },
          ];
          this.emitState();

          if (part.done) {
            finalResponse = part;
          }
        }

        const validation = validateStructuredOutput(
          this.profile,
          rawContent,
          {
            profile: this.profile.name,
            estimator: this.usage.estimator,
            model: this.config.model,
          },
        );

        if (validation.success) {
          finalContent = validation.data.content;
          finalToolCalls = toolCalls;
          if (finalResponse) {
            const tokenUsage = toTokenUsage(finalResponse);
            this.reserveController.recordCompletion(tokenUsage.completionTokens, decision.think);
            this.usage.recordTurn(tokenUsage, preparation, { calibrate: attempt === 1 });
          }
          break;
        }

        const truncated = finalResponse?.done_reason === 'length';
        const issues = [...validation.issues];
        if (truncated) {
          issues.push({
            path: '',
            code: 'output_truncated',
            message: `Output was truncated at num_predict=${turnBudget.maxOutputTokens} (done_reason=length)`,
          });
        }

        const isLastAttempt = attempt === maxAttempts;
        if (finalResponse) {
          const tokenUsage = toTokenUsage(finalResponse);
          if (isLastAttempt) {
            this.reserveController.recordCompletion(tokenUsage.completionTokens, decision.think);
            this.usage.recordTurn(tokenUsage, preparation, { calibrate: false });
          }
        }

        if (isLastAttempt) {
          const attemptsLabel = attempt === 1 ? '1 attempt' : `${attempt} attempts`;
          throw new OutputGuardrailError(
            `Output guardrail rejected the model response after ${attemptsLabel}: ` +
            formatGuardrailIssues(issues),
          );
        }

        // A truncated reply cannot pass validation with the same num_predict;
        // give the retry a larger output budget so it can finish the JSON.
        if (truncated && turnBudget.maxOutputTokens < this.config.numPredict) {
          const expanded = Math.min(
            this.config.numPredict,
            Math.max(turnBudget.maxOutputTokens * 2, 256),
          );
          turnBudget = createContextBudget(
            this.config.numCtx,
            expanded,
            this.config.contextMarginTokens,
          );
          issues.push({
            path: '',
            code: 'num_predict_increased',
            message: `Increasing num_predict to ${expanded} for the retry`,
          });
        }

        this.bus.emit({
          type: 'turn:retry',
          attempt: attempt + 1,
          maxAttempts,
          issues,
        });

        const correctiveMessage: Message = {
          role: 'system',
          content:
            `Your previous response failed output validation: ${formatGuardrailIssues(issues)}. ` +
            'Reply again with only valid JSON matching the required schema: {"content":"<your answer>"}.',
        };
        preparation = prepareMessages(
          [...nextMessages, correctiveMessage],
          turnBudget,
          this.usage.estimator,
        );
        this.usage.recordPreparation(preparation);
      }

      if (finalContent === undefined) {
        throw new Error('No validated model output was produced.');
      }

      const committed = sanitizeMessage({
        role: 'assistant',
        content: finalContent,
        ...(finalToolCalls.length ? { tool_calls: finalToolCalls } : {}),
      });
      this.messages = finalContent || finalToolCalls.length
        ? [...nextMessages, committed]
        : nextMessages;
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Unknown error';
      this.error = message;
      if (caught instanceof OutputGuardrailError) {
        // Pull the whole failed turn back out of history and return the prompt
        // to the input box so the user can edit and resubmit it.
        this.messages = previousMessages;
        this.lastThinking = previousLastThinking;
        this.restoreInputDraft(prompt);
      } else {
        this.messages = nextMessages;
      }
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
