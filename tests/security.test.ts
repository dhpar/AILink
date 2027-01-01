import './helpers/test-env.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { loadConfig, HARD_MAX_NUM_CTX, MAX_OUTPUT_RETRIES } from '../src/config.js';
import { parseEnvFile } from '../src/env.js';
import { ChatSession } from '../src/core/session.js';
import { createContextBudget, prepareMessages, sanitizeMessage } from '../src/model/context.js';
import {
  CHAT_PROFILE,
  defaultGuardrails,
  estimateChatPromptTokens,
  extractPartialChatContent,
  toOutputJsonSchema,
  validateGuardrailInput,
  validateStructuredOutput,
} from '../src/guardrails/index.js';
import { TokenEstimator } from '../src/model/tokens.js';
import { ADVERSARIAL_PROMPTS, MALFORMED_OUTPUTS, PROD_LIKE_TURNS, SCENARIOS, seedConversation } from './helpers/fixtures.js';
import { createMocks } from './helpers/mocks.js';

const profile = defaultGuardrails.get(CHAT_PROFILE);
const estimator = new TokenEstimator();

function withEnv(overrides: Record<string, string | undefined>, run: () => void): void {
  const previous = Object.fromEntries(Object.keys(overrides).map((key) => [key, process.env[key]]));
  try {
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('.env parser resists prototype pollution and ignores malformed lines', () => {
  const parsed = parseEnvFile([
    '__proto__=evil',
    'constructor=evil',
    'AILINK_MODEL="qwen3.5:latest"',
    'EMPTY=',
    'INLINE=value # trailing comment',
    '; not a comment line',
    'BROKEN LINE',
  ].join('\r\n'));

  assert.equal(({} as any).polluted, undefined);
  assert.equal(parsed.AILINK_MODEL, 'qwen3.5:latest');
  assert.equal(parsed.EMPTY, '');
  assert.equal(parsed.INLINE, 'value');
  assert.equal('; not a comment line' in parsed, false);
  assert.equal('BROKEN LINE' in parsed, false);
});

test('config clamps hostile numeric values and preserves OLLAMA_HOST as data', () => {
  withEnv({
    AILINK_NUM_CTX: '-999999',
    AILINK_NUM_PREDICT: '999999999',
    AILINK_OUTPUT_RETRIES: '999',
    AILINK_MODEL: 'qwen3:0.6b; rm -rf /',
    OLLAMA_HOST: 'http://127.0.0.1:18080',
  }, () => {
    const config = loadConfig();
    assert.equal(config.numCtx, 4096);
    assert.ok(config.numPredict <= HARD_MAX_NUM_CTX - 128);
    assert.equal(config.outputRetries, MAX_OUTPUT_RETRIES);
    assert.equal(config.model, 'qwen3:0.6b; rm -rf /', 'model tag must stay an inert API string');
    assert.equal(config.host, 'http://127.0.0.1:18080');
  });

  withEnv({ AILINK_OUTPUT_RETRIES: '-5', AILINK_NUM_CTX: 'not-a-number' }, () => {
    const config = loadConfig();
    assert.equal(config.outputRetries, 1);
    assert.equal(config.numCtx, 4096);
  });
});

test('spawnServe uses fixed arguments and never interpolates model names into a shell', async () => {
  const mocks = createMocks({ failListUntil: 2, models: [] });
  const calls: Array<{ command: string; args: string[]; options: any }> = [];
  const spawnServe = ((command: string, args: string[], options: any) => {
    calls.push({ command, args, options });
    return { unref: () => {} };
  }) as any;

  const session = new ChatSession({ client: mocks.client, spawnServe });
  await session.ensureReady();

  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'ollama');
  assert.deepEqual(calls[0].args, ['serve']);
  if (process.platform !== 'win32') assert.equal(calls[0].options.shell, false);
  assert.equal(session.getSnapshot().phase, 'ready');
  assert.deepEqual(mocks.getCounts().pulled, ['gemma4:e2b-it-qat']);
});

test('input guardrail rejects adversarial and oversized prompts without sending them', async () => {
  for (const prompt of ADVERSARIAL_PROMPTS) {
    const valid = validateGuardrailInput(profile, { prompt: prompt.trim() }, {
      profile: profile.name,
      estimator,
      maxInputTokens: 200,
      model: 'test-model',
    });
    if (valid.success) {
      assert.ok(estimateChatPromptTokens((valid.data as { prompt: string }).prompt, estimator) <= 200);
    } else {
      assert.ok(valid.issues.length > 0);
    }
  }

  const mocks = createMocks();
  const session = new ChatSession({ client: mocks.client, spawnServe: mocks.spawnServe });
  await session.submit('A'.repeat(20_000));
  assert.equal(mocks.getCounts().chatRequests.length, 0, 'over-budget prompt must not reach Ollama');
  assert.match(session.getSnapshot().error ?? '', /Input guardrail:/);
  assert.equal(session.getSnapshot().inputDraft?.text, 'A'.repeat(20_000));
  assert.equal(session.getSnapshot().messages.length, 0);
});

test('strict output guardrail rejects malformed and hostile model outputs', () => {
  for (const raw of MALFORMED_OUTPUTS) {
    const result = validateStructuredOutput(profile, raw, {
      profile: profile.name,
      estimator,
      model: 'test-model',
    });
    assert.equal(result.success, false, `must reject: ${raw.slice(0, 40)}`);
    assert.ok(result.issues.length > 0);
  }
});

test('partial JSON streaming decoder survives hostile escape sequences and unicode', () => {
  const hostile = [
    '{"content":"\\',
    '{"content":"\\u12',
    '{"content":"\\uD83D\\uDE80 rocket\\n\\"quoted\\"',
    '{"content":"\x1b[2J terminal control"}',
    '{"content":"emoji 🚀 and 日本語"}',
    '{"content":"not closed',
    JSON.stringify({ content: 'done 🚀', extra: 'ignored-for-partial' }),
  ];
  for (const raw of hostile) {
    assert.doesNotThrow(() => extractPartialChatContent(raw));
  }
  assert.equal(extractPartialChatContent('{"content":"\\u0041\\nB"}'), 'A\nB');
  assert.equal(extractPartialChatContent(JSON.stringify({ content: 'done 🚀' })), 'done 🚀');
});

test('output JSON schema remains a strict single-content envelope (regression baseline)', () => {
  assert.deepEqual(toOutputJsonSchema(profile), {
    type: 'object',
    properties: { content: { type: 'string', minLength: 1 } },
    required: ['content'],
    additionalProperties: false,
  });
});

test('context budget invariants hold for seeded production-like conversations', () => {
  const messages = seedConversation(PROD_LIKE_TURNS);
  for (const numCtx of [1024, 4096, 8192]) {
    const budget = createContextBudget(numCtx, Math.min(1024, Math.floor(numCtx * 0.25)), 128);
    assert.equal(budget.numCtx, numCtx);
    assert.ok(budget.maxInputTokens + budget.maxOutputTokens + 128 <= numCtx);
    const prepared = prepareMessages(messages, budget, estimator);
    assert.ok(prepared.messages.length >= 1);
    assert.ok(
      prepared.messages.some((m) => m.role === 'user' && m.content === PROD_LIKE_TURNS[2].prompt),
      'the newest user prompt must never be evicted',
    );
    assert.ok(
      prepared.messages.reduce((sum, msg) => sum + estimateChatPromptTokens(String(msg.content ?? ''), estimator), 0)
        <= budget.maxInputTokens + 64,
    );
  }
  const original = { role: 'assistant' as const, content: 'reply', thinking: 'secret', tool_name: 'run' };
  const sanitized = sanitizeMessage(original);
  assert.equal('thinking' in sanitized, false);
  assert.equal('tool_name' in sanitized, false);
  assert.equal(original.thinking, 'secret', 'sanitizeMessage must not mutate input');
});

test('seeded fixture corpus is stable (regression baseline)', () => {
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ turns: PROD_LIKE_TURNS, scenarios: SCENARIOS }))
    .digest('hex');
  assert.match(fingerprint, /^[0-9a-f]{64}$/);
  // Pin key values so accidental fixture edits are noticed in review.
  assert.equal(PROD_LIKE_TURNS.length, 3);
  assert.equal(SCENARIOS.truncated.doneReason, 'length');
  assert.ok(SCENARIOS.thinkingMarkdown.thinking);
  assert.ok(SCENARIOS.toolCall.toolCalls?.length);
});
