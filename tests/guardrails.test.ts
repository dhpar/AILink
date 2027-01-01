import './helpers/test-env.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { loadConfig, MAX_OUTPUT_RETRIES, type HarnessConfig } from '../src/config.js';
import { ChatSession } from '../src/core/session.js';
import type { HarnessEvent, TokenUsage } from '../src/core/types.js';
import {
  chatGuardrailProfile,
  ChatUserInputSchema,
  extractPartialChatContent,
  GuardrailRegistry,
  toOutputJsonSchema,
  validateGuardrailInput,
  validateStructuredOutput,
} from '../src/guardrails/index.js';
import { ContextUsageTracker, createContextBudget, prepareMessages } from '../src/model/context.js';
import { TokenEstimator } from '../src/model/tokens.js';

function streamChunks(
  chunks: string[],
  usage = { prompt_eval_count: 10, eval_count: 5 },
) {
  return (async function* () {
    for (const content of chunks) {
      yield { message: { role: 'assistant', content }, done: false };
    }
    yield {
      message: { role: 'assistant', content: '' },
      done: true,
      ...usage,
    };
  })();
}

function streamWithReason(content: string, evalCount: number, doneReason: string) {
  return (async function* () {
    yield {
      message: { role: 'assistant', content },
      done: true,
      done_reason: doneReason,
      prompt_eval_count: 10,
      eval_count: evalCount,
    };
  })();
}

function createSessionWith(
  chatImpl: (request: any, callIndex: number) => any,
  configOverrides: Partial<HarnessConfig> = {},
) {
  const chatRequests: any[] = [];
  const client = {
    list: async () => ({
      models: [{ name: 'gemma4:e2b-it-qat', model: 'gemma4:e2b-it-qat' }],
    }),
    pull: async () => ({ status: 'success' }),
    generate: async () => ({ response: '', done: true }),
    chat: async (request: any) => {
      chatRequests.push(request);
      return chatImpl(request, chatRequests.length - 1);
    },
  };
  const spawnServe = (() => ({ unref: () => {} })) as any;
  const config: HarnessConfig = { ...loadConfig(), ...configOverrides };
  const session = new ChatSession({ config, client: client as any, spawnServe });
  const events: HarnessEvent[] = [];
  session.bus.subscribe((event) => events.push(event));
  return { session, chatRequests, events };
}

function tokenUsage(promptTokens: number, completionTokens: number): TokenUsage {
  return {
    promptTokens,
    completionTokens,
    totalTokens: promptTokens + completionTokens,
    loadDurationNs: 0,
    promptEvalDurationNs: 0,
    evalDurationNs: 0,
    totalDurationNs: 0,
  };
}

test('config reads AILINK_OUTPUT_RETRIES and clamps it', () => {
  const previous = process.env.AILINK_OUTPUT_RETRIES;
  try {
    process.env.AILINK_OUTPUT_RETRIES = '2';
    assert.equal(loadConfig().outputRetries, 2);
    process.env.AILINK_OUTPUT_RETRIES = '0';
    assert.equal(loadConfig().outputRetries, 0);
    process.env.AILINK_OUTPUT_RETRIES = '999';
    assert.equal(loadConfig().outputRetries, MAX_OUTPUT_RETRIES);
    process.env.AILINK_OUTPUT_RETRIES = 'not-a-number';
    assert.equal(loadConfig().outputRetries, 1);
  } finally {
    if (previous === undefined) delete process.env.AILINK_OUTPUT_RETRIES;
    else process.env.AILINK_OUTPUT_RETRIES = previous;
  }
});

test('chat input schema trims prompts and rejects empty or malformed input', () => {
  const parsed = ChatUserInputSchema.parse({ prompt: '  hello  ' });
  assert.equal(parsed.prompt, 'hello');
  assert.equal(ChatUserInputSchema.safeParse({ prompt: '' }).success, false);
  assert.equal(ChatUserInputSchema.safeParse({ prompt: '   ' }).success, false);
  assert.equal(ChatUserInputSchema.safeParse({ prompt: 42 }).success, false);
  assert.equal(ChatUserInputSchema.safeParse({}).success, false);
});

test('chat input guardrail enforces the prompt token budget', () => {
  const estimator = new TokenEstimator();
  const context = { profile: 'chat', estimator, maxInputTokens: 100 };

  const short = validateGuardrailInput(chatGuardrailProfile, { prompt: 'hello' }, context);
  assert.equal(short.success, true);
  if (short.success) assert.equal(short.data.prompt, 'hello');

  const long = validateGuardrailInput(chatGuardrailProfile, { prompt: 'x'.repeat(2000) }, context);
  assert.equal(long.success, false);
  if (!long.success) {
    assert.equal(long.issues[0].path, 'prompt');
    assert.equal(long.issues[0].code, 'prompt_too_long');
  }
});

test('chat output JSON schema is derived from the Zod schema for Ollama format', () => {
  const schema = toOutputJsonSchema(chatGuardrailProfile);
  assert.equal(schema.$schema, undefined);
  assert.equal(schema.type, 'object');
  assert.deepEqual(schema.required, ['content']);
  assert.equal(schema.additionalProperties, false);
  assert.deepEqual(schema.properties, { content: { type: 'string', minLength: 1 } });
});

test('structured output validation rejects malformed JSON, missing fields, extra fields, and blank content', () => {
  const context = { profile: 'chat' };

  const badJson = validateStructuredOutput(chatGuardrailProfile, '{"content":', context);
  assert.equal(badJson.success, false);
  if (!badJson.success) assert.equal(badJson.issues[0].code, 'invalid_json');

  const missing = validateStructuredOutput(chatGuardrailProfile, '{"foo":"bar"}', context);
  assert.equal(missing.success, false);
  if (!missing.success) assert.ok(missing.issues.some((issue) => issue.path === 'content'));

  const extra = validateStructuredOutput(chatGuardrailProfile, '{"content":"hi","extra":1}', context);
  assert.equal(extra.success, false);

  const blank = validateStructuredOutput(chatGuardrailProfile, '{"content":"   "}', context);
  assert.equal(blank.success, false);

  const ok = validateStructuredOutput(chatGuardrailProfile, '{"content":"  hello  "}', context);
  assert.equal(ok.success, true);
  if (ok.success) assert.equal(ok.data.content, 'hello');
});

test('extractPartialChatContent streams markdown out of incomplete JSON', () => {
  assert.equal(extractPartialChatContent(''), '');
  assert.equal(extractPartialChatContent('{"con'), '');
  assert.equal(extractPartialChatContent('{"content":"Hel'), 'Hel');
  assert.equal(extractPartialChatContent('{"content":"Line 1\\nLine 2'), 'Line 1\nLine 2');
  assert.equal(extractPartialChatContent('{"content":"quote: \\"hi\\"'), 'quote: "hi"');
  assert.equal(extractPartialChatContent('{"content":"\\u263A'), '☺');
  assert.equal(extractPartialChatContent('{"content":"A\\u26'), 'A');
  assert.equal(extractPartialChatContent('{"content":"**done**"}'), '**done**');
});

test('guardrail registry supports named profiles for future agents', () => {
  const registry = new GuardrailRegistry([chatGuardrailProfile]);
  assert.deepEqual(registry.names(), ['chat']);
  assert.equal(registry.has('chat'), true);
  assert.throws(() => registry.get('missing'), /Unknown guardrail profile/);
  assert.throws(() => registry.register(chatGuardrailProfile), /already registered/);

  const plannerProfile = {
    name: 'planner',
    inputSchema: z.object({ goal: z.string().min(1) }).strict(),
    outputSchema: z.object({ steps: z.array(z.string().min(1)).min(1) }).strict(),
  };
  registry.register(plannerProfile);
  assert.deepEqual(registry.names(), ['chat', 'planner']);

  const output = validateStructuredOutput(
    registry.get('planner'),
    '{"steps":["a","b"]}',
    { profile: 'planner', agentId: 'planner', model: 'local' },
  );
  assert.equal(output.success, true);
  if (output.success) assert.deepEqual(output.data, { steps: ['a', 'b'] });

  const jsonSchema = toOutputJsonSchema(registry.get('planner'));
  assert.deepEqual(jsonSchema.required, ['steps']);
  assert.equal(jsonSchema.additionalProperties, false);
});

test('session requests structured JSON via Ollama format and commits parsed content', async () => {
  const { session, chatRequests, events } = createSessionWith(() =>
    streamChunks(['{"con', 'tent":"Hello ', '**world**"}'], { prompt_eval_count: 15, eval_count: 7 }),
  );
  await session.submit('say hi');

  assert.equal(chatRequests.length, 1);
  assert.deepEqual(chatRequests[0].format, toOutputJsonSchema(chatGuardrailProfile));
  assert.equal(chatRequests[0].stream, true);

  const snapshot = session.getSnapshot();
  assert.equal(snapshot.error, null);
  assert.equal(snapshot.isLoading, false);
  assert.equal(snapshot.retriesUsed, 0);
  assert.equal(snapshot.attempt, 1);
  assert.equal(snapshot.maxRetries, 1);
  assert.equal(snapshot.inputDraft, null);
  assert.equal(snapshot.messages.length, 2);
  assert.equal(snapshot.messages[0].role, 'user');
  assert.equal(snapshot.messages[0].content, 'say hi');
  assert.equal(snapshot.messages[1].role, 'assistant');
  assert.equal(snapshot.messages[1].content, 'Hello **world**');
  assert.equal(snapshot.usage.lastPromptTokens, 15);
  assert.equal(snapshot.usage.lastCompletionTokens, 7);
  assert.ok(events.some((event) => event.type === 'turn:start'));
  assert.ok(!events.some((event) => event.type === 'turn:retry'));
});

test('session rejects over-budget prompts before calling the model and restores the raw prompt', async () => {
  // 512 num_ctx - 128 num_predict - 128 margin = 256 input tokens.
  const { session, chatRequests } = createSessionWith(
    () => streamChunks(['{"content":"never"}']),
    { numCtx: 512, numPredict: 128, minNumPredict: 128 },
  );
  await session.ensureReady();

  const raw = `/nothink ${'x'.repeat(2000)}`;
  await session.submit(raw);

  assert.equal(chatRequests.length, 0);
  const snapshot = session.getSnapshot();
  assert.match(snapshot.error ?? '', /Input guardrail: prompt:/);
  assert.match(snapshot.error ?? '', /input budget/);
  assert.equal(snapshot.messages.length, 0);
  assert.equal(snapshot.isLoading, false);
  assert.equal(snapshot.inputDraft?.text, raw);
  assert.ok((snapshot.inputDraft?.seq ?? 0) > 0);
});

test('output guardrail retries invalid model output and reports retry progress', async () => {
  const responses = ['{"wrong":"shape"}', '{"content":"Recovered"}'];
  const { session, chatRequests, events } = createSessionWith(
    (_request, callIndex) => streamChunks([responses[callIndex]]),
    { outputRetries: 1 },
  );
  await session.submit('answer carefully');

  assert.equal(chatRequests.length, 2);
  assert.deepEqual(chatRequests[0].format, toOutputJsonSchema(chatGuardrailProfile));
  assert.deepEqual(chatRequests[1].format, toOutputJsonSchema(chatGuardrailProfile));

  const retryMessages = chatRequests[1].messages as any[];
  assert.ok(retryMessages.some((message) =>
    message.role === 'system' && /failed output validation/.test(message.content)));
  assert.ok(retryMessages.some((message) =>
    message.role === 'user' && message.content === 'answer carefully'));

  const snapshot = session.getSnapshot();
  assert.equal(snapshot.error, null);
  assert.equal(snapshot.retriesUsed, 1);
  assert.equal(snapshot.attempt, 2);
  assert.equal(snapshot.maxRetries, 1);
  assert.equal(snapshot.messages.at(-1)?.content, 'Recovered');

  const retryEvents = events.filter((event) => event.type === 'turn:retry');
  assert.equal(retryEvents.length, 1);
  if (retryEvents[0].type === 'turn:retry') {
    assert.equal(retryEvents[0].attempt, 2);
    assert.equal(retryEvents[0].maxAttempts, 2);
    assert.ok(retryEvents[0].issues.length > 0);
  }
});

test('exhausted output retries roll back the turn and restore the prompt for editing', async () => {
  const responses = ['{"content":"First answer"}', 'not json', '{"still":"invalid"}'];
  const { session, chatRequests, events } = createSessionWith(
    (_request, callIndex) => streamChunks([responses[callIndex] ?? '{}']),
    { outputRetries: 1 },
  );

  await session.submit('first question');
  assert.equal(session.getSnapshot().messages.length, 2);

  await session.submit('second question');
  assert.equal(chatRequests.length, 3);

  const snapshot = session.getSnapshot();
  assert.match(snapshot.error ?? '', /Output guardrail rejected the model response after 2 attempts/);
  assert.match(snapshot.error ?? '', /content/);
  assert.equal(snapshot.isLoading, false);
  assert.equal(snapshot.retriesUsed, 1);
  assert.equal(snapshot.attempt, 2);
  assert.equal(snapshot.inputDraft?.text, 'second question');
  assert.equal(snapshot.messages.length, 2);
  assert.equal(snapshot.messages[0].content, 'first question');
  assert.equal(snapshot.messages[1].content, 'First answer');
  assert.ok(events.some((event) =>
    event.type === 'error' && /Output guardrail rejected/.test(event.message)));
});

test('thinking turns keep enough num_predict after a short non-thinking reply', async () => {
  const responses = [
    { content: '{"content":"Hello!"}', eval_count: 15 },
    { content: '{"content":"About 149.6 million km."}', eval_count: 600 },
  ];
  const { session, chatRequests, events } = createSessionWith(
    (_request, callIndex) => streamWithReason(responses[callIndex].content, responses[callIndex].eval_count, 'stop'),
  );

  await session.submit('hi');
  await session.submit('How far is the sun?');

  assert.equal(chatRequests.length, 2);
  assert.equal(chatRequests[0].think, false);
  assert.equal(chatRequests[0].options.num_predict, 1024);
  assert.equal(chatRequests[1].think, true);
  assert.ok(chatRequests[1].options.num_predict >= 512);
  assert.ok(!events.some((event) => event.type === 'turn:retry'));

  const snapshot = session.getSnapshot();
  assert.equal(snapshot.error, null);
  assert.equal(snapshot.retriesUsed, 0);
  assert.equal(snapshot.messages.at(-1)?.content, 'About 149.6 million km.');
});

test('output truncated at num_predict expands the reserve before retrying', async () => {
  const responses = [
    { content: '{"content":"Hello!"}', eval_count: 15, done_reason: 'stop' },
    { content: '', eval_count: 128, done_reason: 'length' },
    { content: '{"content":"About 149.6 million km."}', eval_count: 220, done_reason: 'stop' },
  ];
  const { session, chatRequests, events } = createSessionWith(
    (_request, callIndex) => streamWithReason(
      responses[callIndex].content,
      responses[callIndex].eval_count,
      responses[callIndex].done_reason,
    ),
  );

  await session.submit('hi');
  await session.submit('hi again');

  assert.equal(chatRequests.length, 3);
  assert.equal(chatRequests[1].options.num_predict, 128);
  assert.ok(chatRequests[2].options.num_predict > chatRequests[1].options.num_predict);

  const retry = events.find((event) => event.type === 'turn:retry');
  assert.ok(retry && retry.type === 'turn:retry');
  assert.ok(retry.issues.some((issue) => issue.code === 'output_truncated'));
  assert.ok(retry.issues.some((issue) => issue.code === 'num_predict_increased'));

  const snapshot = session.getSnapshot();
  assert.equal(snapshot.error, null);
  assert.equal(snapshot.messages.at(-1)?.content, 'About 149.6 million km.');
});

test('exhausted truncated output reports done_reason=length in the error', async () => {
  const responses = [
    { content: '{"content":"Hello!"}', eval_count: 15, done_reason: 'stop' },
    { content: '', eval_count: 128, done_reason: 'length' },
  ];
  const { session } = createSessionWith(
    (_request, callIndex) => streamWithReason(
      responses[callIndex].content,
      responses[callIndex].eval_count,
      responses[callIndex].done_reason,
    ),
    { outputRetries: 0 },
  );

  await session.submit('hi');
  await session.submit('hi again');

  assert.match(session.getSnapshot().error ?? '', /done_reason=length/);
});

test('output guardrail makes a single attempt when outputRetries is 0', async () => {
  const { session, chatRequests } = createSessionWith(
    () => streamChunks(['{"content":""}']),
    { outputRetries: 0 },
  );
  await session.submit('hello');

  assert.equal(chatRequests.length, 1);
  const snapshot = session.getSnapshot();
  assert.match(snapshot.error ?? '', /after 1 attempt/);
  assert.equal(snapshot.retriesUsed, 0);
  assert.equal(snapshot.attempt, 1);
  assert.equal(snapshot.inputDraft?.text, 'hello');
  assert.equal(snapshot.messages.length, 0);
});

test('session estimates prompt tokens live and strips per-turn think directives', () => {
  const { session } = createSessionWith(() => streamChunks(['{"content":"ok"}']));
  assert.equal(session.estimatePromptTokens(''), 0);
  assert.equal(session.estimatePromptTokens('   '), 0);

  const plain = session.estimatePromptTokens('Explain this');
  assert.ok(plain > 0);
  assert.equal(session.estimatePromptTokens('/nothink Explain this'), plain);
  assert.equal(session.estimatePromptTokens('/think Explain this'), plain);
  assert.equal(session.getPromptBudgetTokens(), 2944);

  assert.equal(session.estimatePromptChars('  Explain this  '), 12);
  assert.equal(session.estimatePromptChars('/nothink Explain this'), 12);
  assert.equal(session.getCharLimitForTokens(100), Math.floor((100 - 4) * 3.5));

  const measuredUser = session.measureMessage({ role: 'user', content: 'Explain this' });
  assert.equal(measuredUser.chars, 12);
  assert.equal(measuredUser.tokens, plain);
  const measuredAssistant = session.measureMessage({ role: 'assistant', content: 'Hello' });
  assert.equal(measuredAssistant.chars, 5);
  assert.equal(
    measuredAssistant.tokens,
    session.measureMessage({ role: 'user', content: 'Hello' }).tokens,
  );
  const measuredToolCall = session.measureMessage({
    role: 'assistant',
    content: '',
    tool_calls: [{ function: { name: 'read_file', arguments: { path: 'a.ts' } } }],
  });
  assert.equal(measuredToolCall.chars, 0);
  assert.ok(measuredToolCall.tokens > 4);
});

test('ContextUsageTracker skips estimator calibration when calibrate is false', () => {
  const budget = createContextBudget(4096, 1024, 128);
  const tracker = new ContextUsageTracker(budget);
  const first = prepareMessages([{ role: 'user', content: 'Hello' }], budget);
  tracker.recordPreparation(first);
  tracker.recordTurn(tokenUsage(40, 5), first);
  assert.equal(tracker.getSnapshot().calibrationSamples, 0);

  const second = prepareMessages([
    { role: 'user', content: 'Hello' },
    { role: 'assistant', content: 'x'.repeat(250) },
  ], budget);
  tracker.recordPreparation(second);
  tracker.recordTurn(tokenUsage(140, 5), second, { calibrate: false });
  assert.equal(tracker.getSnapshot().calibrationSamples, 0);
  assert.equal(tracker.getSnapshot().charsPerToken, 3.5);
});
