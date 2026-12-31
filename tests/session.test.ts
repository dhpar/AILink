import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig, HARD_MAX_NUM_CTX } from '../src/config.js';
import { ChatSession, toTokenUsage } from '../src/core/session.js';
import { mergeToolCalls } from '../src/model/stream.js';

function makeStream(parts: any[]) {
  return (async function* () {
    for (const part of parts) yield part;
  })();
}

interface MockOptions {
  models?: string[];
  failListUntil?: number;
  failGenerateUntil?: number;
  chatImpl?: (request: any) => Promise<any>;
}

function createMocks(options: MockOptions = {}) {
  const chatRequests: any[] = [];
  const generateRequests: any[] = [];
  const pulled: string[] = [];
  let listCount = 0;
  let serveCount = 0;
  let generateFailures = options.failGenerateUntil ?? 0;

  const client = {
    list: async () => {
      listCount++;
      if (options.failListUntil && listCount <= options.failListUntil) {
        throw new Error('connection refused');
      }
      return {
        models: (options.models ?? ['gemma4:e2b-it-qat']).map((name) => ({ name, model: name })),
      };
    },
    pull: async ({ model }: { model: string }) => {
      pulled.push(model);
      return { status: 'success' };
    },
    generate: async (request: any) => {
      generateRequests.push(request);
      if (generateFailures > 0) {
        generateFailures--;
        throw new Error('cold load failed');
      }
      return { response: '', done: true };
    },
    chat: async (request: any) => {
      chatRequests.push(request);
      if (options.chatImpl) return options.chatImpl(request);
      return makeStream([
        { message: { role: 'assistant', content: '{"content":"Hi there"}' }, done: false },
        {
          message: { role: 'assistant', content: '' },
          done: true,
          prompt_eval_count: 12,
          eval_count: 3,
          load_duration: 100,
          prompt_eval_duration: 200,
          eval_duration: 300,
          total_duration: 600,
        },
      ]);
    },
  };

  const spawnServe = (() => {
    serveCount++;
    return { unref: () => {} };
  }) as any;

  const getCounts = () => ({ listCount, serveCount, pulled: [...pulled], chatRequests, generateRequests });
  return { client, spawnServe, getCounts };
}

test('config env overrides are applied and num_ctx is capped', () => {
  const envKeys = ['AILINK_MODEL', 'AILINK_NUM_CTX', 'AILINK_THINK'] as const;
  const previous = envKeys.map((key) => [key, process.env[key]] as const);
  try {
    process.env.AILINK_MODEL = 'qwen3:4b';
    process.env.AILINK_NUM_CTX = '999999';
    process.env.AILINK_THINK = 'false';
    const config = loadConfig();
    assert.equal(config.model, 'qwen3:4b');
    assert.equal(config.numCtx, HARD_MAX_NUM_CTX);
    assert.equal(config.think, false);
    assert.ok(config.numPredict <= config.numCtx - 128);
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('mergeToolCalls merges streamed fragments by index without duplicating names', () => {
  const first = mergeToolCalls([], [{ function: { name: 'getOSProcessTree', arguments: {} } } as any]);
  const second = mergeToolCalls(first, [{ function: { name: '', arguments: { limit: 10 } } } as any]);
  assert.equal(second.length, 1);
  assert.equal(second[0].function.name, 'getOSProcessTree');
  assert.deepEqual(second[0].function.arguments, { limit: 10 });
});

test('ensureReady starts Ollama, pulls missing model, and runs only once', async () => {
  const mocks = createMocks({ failListUntil: 3, models: [] });
  const session = new ChatSession({ client: mocks.client, spawnServe: mocks.spawnServe });

  await Promise.all([session.ensureReady(), session.ensureReady(), session.ensureReady()]);

  const counts = mocks.getCounts();
  assert.equal(counts.serveCount, 1);
  assert.deepEqual(counts.pulled, ['gemma4:e2b-it-qat']);
  assert.equal(counts.generateRequests.length, 1);
  assert.equal(counts.generateRequests[0].options.num_ctx, 4096);
  assert.equal(session.getSnapshot().phase, 'ready');
  assert.equal(session.getSnapshot().error, null);
});

test('cold model load is warmed up with num_ctx and retried before first chat', async () => {
  const mocks = createMocks({ failGenerateUntil: 2 });
  const session = new ChatSession({ client: mocks.client, spawnServe: mocks.spawnServe });

  await session.submit('hello');

  assert.equal(mocks.getCounts().generateRequests.length, 3);
  assert.equal(session.getSnapshot().phase, 'ready');
  assert.equal(session.getSnapshot().error, null);
  assert.equal(mocks.getCounts().chatRequests.length, 1);
});

test('submit enforces num_ctx/num_predict and strips thinking from history', async () => {
  const mocks = createMocks();
  const session = new ChatSession({ client: mocks.client, spawnServe: mocks.spawnServe });
  await session.ensureReady();

  await session.submit('hello');
  const firstRequest = mocks.getCounts().chatRequests[0];
  assert.equal(firstRequest.options.num_ctx, 4096);
  assert.equal(firstRequest.options.num_predict, 1024);
  assert.equal(firstRequest.keep_alive, '10m');
  assert.equal(firstRequest.stream, true);

  const usage = session.getSnapshot().usage;
  assert.equal(usage.lastPromptTokens, 12);
  assert.equal(usage.lastCompletionTokens, 3);
  assert.equal(usage.projectedTokens, 12 + 1024);
  assert.equal(session.getSnapshot().messages.at(-1)?.thinking, undefined);

  // Second turn must not send thinking text from the first turn.
  await session.submit('again');
  const secondRequest = mocks.getCounts().chatRequests[1];
  assert.ok(!secondRequest.messages.some((m: any) => m.thinking));
  assert.equal(secondRequest.messages.at(-1).content, 'again');
});

test('streaming accumulates thinking for display and merges tool calls into history', async () => {
  const mocks = createMocks({
    chatImpl: async () => makeStream([
      { message: { role: 'assistant', thinking: 'internal ', content: '{"con', tool_calls: [{ function: { name: 'getOSProcessTree', arguments: {} } }] }, done: false },
      { message: { role: 'assistant', thinking: 'reasoning', content: 'tent":"Checking"}', tool_calls: [{ function: { name: '', arguments: { maxDepth: 2 } } }] }, done: false },
      { message: { role: 'assistant', content: '' }, done: true, prompt_eval_count: 20, eval_count: 9 },
    ]),
  });
  const session = new ChatSession({ client: mocks.client, spawnServe: mocks.spawnServe });
  await session.submit('inspect processes');

  const snapshot = session.getSnapshot();
  assert.equal(snapshot.lastThinking, 'internal reasoning');
  assert.equal(snapshot.messages.at(-1)?.content, 'Checking');
  assert.equal(snapshot.messages.at(-1)?.thinking, undefined);
  assert.equal(snapshot.messages.at(-1)?.tool_calls?.length, 1);
  assert.equal(snapshot.messages.at(-1)?.tool_calls?.[0].function.name, 'getOSProcessTree');
  assert.deepEqual(snapshot.messages.at(-1)?.tool_calls?.[0].function.arguments, { maxDepth: 2 });
  assert.equal(snapshot.usage.lastCompletionTokens, 9);
});

test('chat errors are surfaced without polluting history', async () => {
  const mocks = createMocks({
    chatImpl: async () => {
      throw new Error('model unavailable');
    },
  });
  const errors: string[] = [];
  const session = new ChatSession({ client: mocks.client, spawnServe: mocks.spawnServe });
  session.bus.subscribe((event) => {
    if (event.type === 'error') errors.push(event.message);
  });

  await session.submit('hello');
  const snapshot = session.getSnapshot();
  assert.equal(snapshot.error, 'model unavailable');
  assert.deepEqual(errors, ['model unavailable']);
  assert.equal(snapshot.messages.length, 1);
  assert.equal(snapshot.messages[0].role, 'user');
  assert.equal(snapshot.isLoading, false);
});

test('toTokenUsage handles missing timing fields', () => {
  const usage = toTokenUsage({ prompt_eval_count: 5, eval_count: 7 } as any);
  assert.equal(usage.promptTokens, 5);
  assert.equal(usage.completionTokens, 7);
  assert.equal(usage.totalTokens, 12);
  assert.equal(usage.totalDurationNs, 0);
});

test('num_predict adapts to real completion counts and frees history budget', async () => {
  const completions = [300, 20];
  const mocks = createMocks({
    chatImpl: async () => makeStream([
      { message: { role: 'assistant', content: '{"content":"ok"}' }, done: true, prompt_eval_count: 50, eval_count: completions.shift() ?? 20 },
    ]),
  });
  const session = new ChatSession({ client: mocks.client, spawnServe: mocks.spawnServe });

  await session.submit('first');
  assert.equal(mocks.getCounts().chatRequests[0].options.num_predict, 1024);
  assert.equal(session.getSnapshot().usage.inputBudget, 2944);

  // 300 completion tokens -> ceil(300 * 1.5 + 64) = 514
  await session.submit('second');
  assert.equal(mocks.getCounts().chatRequests[1].options.num_predict, 514);
  assert.equal(session.getSnapshot().usage.outputReserve, 514);
  assert.equal(session.getSnapshot().usage.inputBudget, 3454);

  // 20 completion tokens -> ewma = 0.4*20 + 0.6*300 = 188 -> ceil(188*1.5+64) = 346
  await session.submit('third');
  assert.equal(mocks.getCounts().chatRequests[2].options.num_predict, 346);

  session.clear();
  assert.equal(session.getSnapshot().usage.outputReserve, 1024);
  assert.equal(session.getSnapshot().usage.inputBudget, 2944);
});

test('think mode supports session commands and per-turn directives', async () => {
  const mocks = createMocks();
  const session = new ChatSession({ client: mocks.client, spawnServe: mocks.spawnServe });
  await session.ensureReady();

  // Auto mode: short prompt skips thinking.
  await session.submit('hello');
  assert.equal(mocks.getCounts().chatRequests[0].think, false);
  assert.equal(session.getSnapshot().lastThink, false);

  session.setThinkMode('on');
  await session.submit('hello again');
  assert.equal(mocks.getCounts().chatRequests[1].think, true);

  const forcedOff = '/nothink Explain this';
  await session.submit(forcedOff);
  assert.equal(mocks.getCounts().chatRequests[2].think, false);
  assert.equal(mocks.getCounts().chatRequests[2].messages.at(-1).content, 'Explain this');

  session.setThinkMode('off');
  const forcedOn = '/think Explain why';
  await session.submit(forcedOn);
  assert.equal(mocks.getCounts().chatRequests[3].think, true);
  assert.equal(mocks.getCounts().chatRequests[3].messages.at(-1).content, 'Explain why');
});

test('setModel swaps the active model and re-runs readiness for the new model', async () => {
  const mocks = createMocks();
  const session = new ChatSession({ client: mocks.client, spawnServe: mocks.spawnServe });
  await session.ensureReady();
  assert.equal(session.getSnapshot().model, 'gemma4:e2b-it-qat');
  assert.equal(session.getSnapshot().numCtx, 4096);

  session.setModel('qwen3.5:latest');
  assert.equal(session.getModel(), 'qwen3.5:latest');
  assert.equal(session.getSnapshot().model, 'qwen3.5:latest');

  await session.submit('hello');
  const counts = mocks.getCounts();
  assert.ok(counts.pulled.includes('qwen3.5:latest'), 'new model must be pulled/warmed on next turn');
  assert.equal(counts.generateRequests.length, 2, 'readiness must re-run for the new model');
  assert.equal(counts.chatRequests[0].model, 'qwen3.5:latest');
  assert.equal(session.getSnapshot().error, null);
});

test('session calibrates estimator from real Ollama prompt counts across turns', async () => {
  const promptCounts = [100, 200];
  const mocks = createMocks({
    chatImpl: async () => makeStream([
      {
        message: { role: 'assistant', content: '{"content":"ok"}' },
        done: true,
        prompt_eval_count: promptCounts.shift() ?? 200,
        eval_count: 5,
      },
    ]),
  });
  const session = new ChatSession({ client: mocks.client, spawnServe: mocks.spawnServe });

  await session.submit('seed prompt');
  assert.equal(session.getSnapshot().usage.calibrationSamples, 0);

  const added = 'x'.repeat(250);
  await session.submit(added);
  // Marginal delta: 252 chars (250 + the 2-char "ok" reply) / 100 tokens = 2.52 ch/tok
  // -> 3.5 + 0.35 * (2.52 - 3.5) = 3.16
  assert.equal(session.getSnapshot().usage.calibrationSamples, 1);
  assert.equal(session.getSnapshot().usage.charsPerToken, 3.16);
});
