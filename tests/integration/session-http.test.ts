import '../helpers/test-env.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../../src/config.js';
import { ChatSession } from '../../src/core/session.js';
import type { HarnessEvent } from '../../src/core/types.js';
import { PROD_LIKE_TURNS, SCENARIOS, seedConversation } from '../helpers/fixtures.js';
import { FakeOllamaServer, withFakeOllama } from '../helpers/mock-ollama.js';

/** Build a real ChatSession wired to a fake Ollama HTTP server via OLLAMA_HOST. */
function sessionFor(server: FakeOllamaServer, overrides: Partial<ReturnType<typeof loadConfig>> = {}) {
  const events: HarnessEvent[] = [];
  const spawnCalls: Array<{ command: string; args: string[] }> = [];
  const config = { ...loadConfig(), host: server.url, ...overrides };
  const session = new ChatSession({
    config,
    spawnServe: ((command: string, args: string[]) => {
      spawnCalls.push({ command, args });
      return { unref: () => {} };
    }) as any,
  });
  session.bus.subscribe((event) => events.push(event));
  return { session, events, spawnCalls };
}

test('startup discovers, pulls, and warms a model over real HTTP when Ollama is initially down', async () => {
  await withFakeOllama({ failTagsUntil: 2, installedModels: [] }, async (server) => {
    const { session, events, spawnCalls } = sessionFor(server);
    await session.ensureReady();

    const tags = server.getRequests('/api/tags');
    assert.ok(tags.length >= 3, 'must retry /api/tags before spawning Ollama');
    assert.equal(spawnCalls.length, 1);
    assert.deepEqual(spawnCalls[0].args, ['serve']);
    assert.deepEqual(server.getRequests('/api/pull').map((r) => r.body.name), ['gemma4:e2b-it-qat']);
    assert.equal(server.getRequests('/api/generate')[0].body.options.num_ctx, 4096);
    assert.equal(session.getSnapshot().phase, 'ready');
    assert.ok(events.some((e) => e.type === 'session:ready' && e.model === 'gemma4:e2b-it-qat'));
  });
});

test('seeded multi-turn conversation streams markdown and calibrates token estimates', async () => {
  await withFakeOllama({
    scenarios: PROD_LIKE_TURNS.map((turn, index) => ({
      content: turn.content,
      thinking: turn.thinking,
      promptTokens: turn.promptTokens,
      completionTokens: turn.completionTokens,
      toolCalls: index === 1 ? SCENARIOS.toolCall.toolCalls : undefined,
    })),
  }, async (server) => {
    const { session, events } = sessionFor(server);
    await session.ensureReady();

    for (const turn of PROD_LIKE_TURNS) {
      await session.submit(turn.prompt);
      assert.equal(session.getSnapshot().error, null);
      assert.equal(session.getSnapshot().messages.at(-1)?.content, turn.content);
    }

    const snapshots = events.filter((e) => e.type === 'state:changed').map((e) => e.snapshot);
    assert.ok(snapshots.length > PROD_LIKE_TURNS.length * 2, 'streaming must emit incremental state');

    const chats = server.getRequests('/api/chat');
    assert.equal(chats.length, 3);
    assert.equal(chats[0].body.format.type, 'object');
    assert.equal(chats[0].body.format.additionalProperties, false);
    assert.equal(chats[0].body.options.num_ctx, 4096);
    assert.equal(chats[1].body.think, true, '/think directive must enable thinking');
    assert.ok(session.getSnapshot().usage.charsPerToken > 0);
    assert.equal(session.getSnapshot().usage.lastPromptTokens, PROD_LIKE_TURNS[2].promptTokens);
    assert.ok(session.getSnapshot().messages.some((m) => m.tool_calls?.length), 'tool calls must enter history');
    assert.equal(session.getSnapshot().messages.some((m) => m.thinking), false, 'thinking must stay out of history');
  });
});

test('invalid model output triggers a corrective retry and commits only the valid reply', async () => {
  await withFakeOllama({ scenarios: [SCENARIOS.invalidJson, SCENARIOS.plain] }, async (server) => {
    const { session, events } = sessionFor(server);
    await session.submit('How far is the sun?');

    assert.equal(session.getSnapshot().error, null);
    assert.equal(session.getSnapshot().retriesUsed, 1);
    assert.equal(session.getSnapshot().messages.length, 2);
    assert.equal(session.getSnapshot().messages[1].content, SCENARIOS.plain.content);
    const retries = events.filter((e) => e.type === 'turn:retry');
    assert.equal(retries.length, 1);
    assert.ok(server.getRequests('/api/chat').length === 2);
  });
});

test('done_reason=length expands an adapted num_predict before the retry', async () => {
  await withFakeOllama({
    scenarios: [{ ...SCENARIOS.plain, completionTokens: 8 }, SCENARIOS.truncated, SCENARIOS.plain],
  }, async (server) => {
    const { session, events } = sessionFor(server);
    await session.submit('Short question');
    await session.submit('Write a very long explanation');

    const chats = server.getRequests('/api/chat');
    assert.equal(chats.length, 3);
    assert.ok(
      chats[2].body.options.num_predict > chats[1].body.options.num_predict,
      'truncation must expand the adapted num_predict on retry',
    );
    assert.equal(session.getSnapshot().error, null);
    const retries = events.filter((e) => e.type === 'turn:retry');
    assert.ok(retries.some((e) => e.type === 'turn:retry' && e.issues.some((i) => i.code === 'output_truncated')));
  });
});

test('exhausted retries roll back history and restore the prompt draft', async () => {
  await withFakeOllama({ scenarios: [SCENARIOS.invalidJson, SCENARIOS.strictViolation] }, async (server) => {
    const { session } = sessionFor(server, { outputRetries: 1 });
    await session.submit('Give me a strict answer');

    assert.match(session.getSnapshot().error ?? '', /Output guardrail rejected the model response/);
    assert.equal(session.getSnapshot().messages.length, 0);
    assert.equal(session.getSnapshot().inputDraft?.text, 'Give me a strict answer');
  });
});

test('setModel re-runs readiness over HTTP and sends the new model tag', async () => {
  await withFakeOllama({ installedModels: ['gemma4:e2b-it-qat'] }, async (server) => {
    const { session, events } = sessionFor(server);
    await session.ensureReady();
    session.setModel('qwen3.5:latest');
    await session.submit('Hello new model');

    assert.deepEqual(server.getRequests('/api/pull').map((r) => r.body.name), ['qwen3.5:latest']);
    assert.equal(server.getRequests('/api/chat')[0].body.model, 'qwen3.5:latest');
    assert.equal(session.getSnapshot().model, 'qwen3.5:latest');
    assert.ok(events.some((e) => e.type === 'session:ready' && e.model === 'qwen3.5:latest'));
  });
});

test('HTTP 500 from the model surfaces an error without corrupting history', async () => {
  await withFakeOllama({ scenarios: [{ ...SCENARIOS.plain, httpError: 500 }, SCENARIOS.plain] }, async (server) => {
    const { session } = sessionFor(server);
    await session.submit('First prompt');

    assert.ok(session.getSnapshot().error);
    assert.equal(session.getSnapshot().messages.length, 1, 'user message kept on transport error');
    server.reset();
    session.clear();
    await session.submit('Second prompt');
    assert.equal(session.getSnapshot().error, null);
    assert.equal(session.getSnapshot().messages.at(-1)?.content, SCENARIOS.plain.content);
  });
});

test('long seeded history is trimmed to stay inside num_ctx', async () => {
  const longTurns = Array.from({ length: 30 }, (_, i) => ({
    prompt: `Question ${i}: ${'explain context management '.repeat(8)}`,
    content: `Answer ${i}: ${'context budget details '.repeat(10)}`,
    promptTokens: 80,
    completionTokens: 100,
  }));
  await withFakeOllama({ scenarios: longTurns.map((t) => ({ content: t.content, promptTokens: t.promptTokens, completionTokens: t.completionTokens })) }, async (server) => {
    const { session } = sessionFor(server, { numCtx: 1024, numPredict: 256, minNumPredict: 64 });
    for (const turn of longTurns) await session.submit(turn.prompt);

    const lastRequest = server.getRequests('/api/chat').at(-1)!.body;
    assert.equal(lastRequest.options.num_ctx, 1024);
    assert.ok(lastRequest.messages.length < longTurns.length * 2, 'oldest messages must be trimmed');
    assert.equal(lastRequest.messages.at(-1).content, longTurns.at(-1)!.prompt.trim());
    assert.equal(session.getSnapshot().error, null);
    assert.equal(seedConversation(longTurns).length, 60);
  });
});
