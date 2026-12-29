import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ContextUsageTracker,
  createContextBudget,
  estimateMessageTokens,
  estimateTokens,
  prepareMessages,
  sanitizeMessage,
  TokenEstimator,
} from '../src/model/context.js';

test('createContextBudget reserves output and margin tokens', () => {
  const budget = createContextBudget(4096, 1024, 128);
  assert.equal(budget.numCtx, 4096);
  assert.equal(budget.maxOutputTokens, 1024);
  assert.equal(budget.maxInputTokens, 2944);
  assert.throws(() => createContextBudget(128, 128));
  assert.throws(() => createContextBudget(4096, 4096));
});

test('estimateTokens is conservative and non-empty text costs at least one token', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens('a'), 1);
  assert.ok(estimateTokens('hello world') <= 10);
  assert.ok(estimateMessageTokens({ role: 'user', content: 'hello' }) > estimateTokens('hello'));
});

test('prepareMessages strips thinking and tool_name without mutating inputs', () => {
  const budget = createContextBudget(4096, 512);
  const original = [
    { role: 'system', content: 'Be brief.' },
    { role: 'user', content: 'Hi' },
    { role: 'assistant', content: 'Hello', thinking: 'secret thoughts', tool_name: 'noop' },
  ];
  const prepared = prepareMessages(original, budget);

  assert.equal(prepared.stats.droppedMessages, 0);
  assert.equal(prepared.messages.length, 3);
  assert.equal(prepared.messages[2].thinking, undefined);
  assert.equal(prepared.messages[2].tool_name, undefined);
  assert.equal(original[2].thinking, 'secret thoughts');
  assert.deepEqual(sanitizeMessage(original[2]), { role: 'assistant', content: 'Hello' });
});

test('prepareMessages drops the oldest turns first and keeps the current user prompt', () => {
  const budget = createContextBudget(1024, 256, 64); // 704 token input budget
  const messages = [
    { role: 'system', content: 'System rules' },
    { role: 'user', content: 'A'.repeat(1200) },
    { role: 'assistant', content: 'B'.repeat(1200) },
    { role: 'user', content: 'C'.repeat(1200) },
    { role: 'assistant', content: 'D'.repeat(1200) },
    { role: 'user', content: 'latest prompt' },
  ];

  const prepared = prepareMessages(messages, budget);
  assert.equal(prepared.messages[0].role, 'system');
  assert.equal(prepared.messages.at(-1)?.content, 'latest prompt');
  assert.ok(prepared.stats.droppedMessages > 0);
  assert.ok(prepared.stats.estimatedInputTokens <= budget.maxInputTokens);
  assert.ok(!prepared.messages.some((m) => m.content === 'A'.repeat(1200)));
});

test('prepareMessages truncates an oversized newest message to fit the budget', () => {
  const budget = createContextBudget(1024, 256, 64);
  const huge = 'x'.repeat(5000);
  const prepared = prepareMessages([{ role: 'user', content: huge }], budget);

  assert.equal(prepared.messages.length, 1);
  assert.equal(prepared.messages[0].role, 'user');
  assert.ok(prepared.messages[0].content.includes('[truncated]'));
  assert.ok(prepared.stats.estimatedInputTokens <= budget.maxInputTokens);
  assert.equal(prepared.stats.truncatedMessages, 1);
});

test('ContextUsageTracker calibrates with real Ollama token counts', () => {
  const budget = createContextBudget(4096, 1024, 128);
  const tracker = new ContextUsageTracker(budget);
  const prep = prepareMessages([{ role: 'user', content: 'Hi' }], budget);
  tracker.recordPreparation(prep);
  const usage = tracker.recordTurn({
    promptTokens: 800,
    completionTokens: 120,
    totalTokens: 920,
    loadDurationNs: 0,
    promptEvalDurationNs: 0,
    evalDurationNs: 0,
    totalDurationNs: 0,
  });

  assert.equal(usage.lastPromptTokens, 800);
  assert.equal(usage.lastCompletionTokens, 120);
  assert.equal(usage.projectedTokens, 1824); // 800 prompt + 1024 output reserve
  assert.equal(usage.percentUsed, Math.round((920 / 4096) * 100));
  assert.equal(usage.limit, 4096);
  assert.equal(usage.maxOutputReserve, 1024);
  assert.equal(usage.charsPerToken, 3.5);
  assert.equal(usage.calibrationSamples, 0);
});

test('TokenEstimator calibrates from marginal prompt deltas and ignores non-prefix turns', () => {
  const estimator = new TokenEstimator();
  assert.equal(estimator.getCharsPerToken(), 3.5);

  const first = [{ role: 'user' as const, content: 'Hello' }];
  // First turn establishes a baseline only; framing may be any size.
  assert.equal(estimator.observeTurn(first, 40), false);
  assert.equal(estimator.getSamples(), 0);

  // Second turn adds 250 chars. Real prompt delta is 100 tokens (2.5 ch/tok),
  // framing cancels out in the difference.
  const added = 'x'.repeat(250);
  const second = [...first, { role: 'assistant' as const, content: added }];
  assert.equal(estimator.observeTurn(second, 140), true);
  assert.equal(estimator.getSamples(), 1);
  assert.ok(estimator.getCharsPerToken() < 3.5);
  assert.equal(estimator.getCharsPerToken(), 3.15); // 3.5 + 0.35*(2.5 - 3.5)

  // A trimmed/non-prefix history cannot yield a clean marginal delta.
  const trimmed = [{ role: 'user' as const, content: 'Different' }, ...second];
  assert.equal(estimator.observeTurn(trimmed, 300), false);
  assert.equal(estimator.getSamples(), 1);

  // Tiny deltas are ignored to avoid amplifying noise.
  estimator.reset();
  assert.equal(estimator.getCharsPerToken(), 3.5);
  assert.equal(estimator.observeTurn(first, 40), false);
  assert.equal(estimator.observeTurn([...first, { role: 'user', content: 'ok' }], 42), false);
  assert.equal(estimator.getSamples(), 0);
});

test('calibrated estimator changes history trimming and tracker snapshot', () => {
  const budget = createContextBudget(1024, 256, 64); // 704 token input budget
  const estimator = new TokenEstimator();
  estimator.observeTurn([{ role: 'user', content: 'seed prompt' }], 50);
  estimator.observeTurn(
    [{ role: 'user', content: 'seed prompt' }, { role: 'assistant', content: 'z'.repeat(250) }],
    150,
  );

  const text = 'q'.repeat(4000);
  const prepared = prepareMessages([{ role: 'user', content: text }], budget, estimator);
  assert.ok(estimator.getCharsPerToken() < 3.5);
  // Lower calibrated chars/token fits fewer characters into the same token budget.
  assert.ok(prepared.messages[0].content.length > 2000);
  assert.ok(prepared.messages[0].content.length < Math.floor(704 * 3.5));

  const tracker = new ContextUsageTracker(budget, estimator, 256);
  tracker.recordPreparation(prepared);
  tracker.recordTurn({
    promptTokens: 150,
    completionTokens: 30,
    totalTokens: 180,
    loadDurationNs: 0,
    promptEvalDurationNs: 0,
    evalDurationNs: 0,
    totalDurationNs: 0,
  });
  assert.equal(tracker.getSnapshot().calibrationSamples, estimator.getSamples());
  assert.equal(tracker.getSnapshot().charsPerToken, estimator.getCharsPerToken());
});

test('ContextUsageTracker.setBudget switches the active adaptive reserve', () => {
  const budget = createContextBudget(4096, 1024, 128);
  const tracker = new ContextUsageTracker(budget);
  tracker.setBudget(createContextBudget(4096, 244, 128));

  const snapshot = tracker.getSnapshot();
  assert.equal(snapshot.outputReserve, 244);
  assert.equal(snapshot.maxOutputReserve, 1024);
  assert.equal(snapshot.inputBudget, 3724);
  assert.equal(snapshot.limit, 4096);
});
