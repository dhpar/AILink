import assert from 'node:assert/strict';
import test from 'node:test';
import { decideThink, OutputReserveController } from '../src/model/policy.js';

test('decideThink auto mode skips thinking for short simple prompts', () => {
  const decision = decideThink('hello', { mode: 'auto', configThink: true });
  assert.equal(decision.think, false);
  assert.equal(decision.prompt, 'hello');
});

test('decideThink auto mode enables thinking for complex prompts', () => {
  for (const prompt of [
    'Explain how the context budget works',
    '```ts\nconst x = 1;\n```',
    'a'.repeat(90),
    'line one\nline two',
  ]) {
    assert.equal(decideThink(prompt, { mode: 'auto', configThink: true }).think, true, prompt);
  }
});

test('decideThink supports session modes and per-turn /think and /nothink overrides', () => {
  assert.equal(decideThink('hello', { mode: 'on', configThink: true }).think, true);
  assert.equal(decideThink('Explain how this works', { mode: 'off', configThink: true }).think, false);

  const forcedOn = decideThink('/think Explain why', { mode: 'off', configThink: true });
  assert.equal(forcedOn.think, true);
  assert.equal(forcedOn.prompt, 'Explain why');

  const forcedOff = decideThink('/nothink Explain why', { mode: 'on', configThink: true });
  assert.equal(forcedOff.think, false);
  assert.equal(forcedOff.prompt, 'Explain why');
});

test('decideThink respects AILINK_THINK=false as a hard ceiling', () => {
  assert.equal(decideThink('hello', { mode: 'on', configThink: false }).think, false);
  assert.equal(decideThink('/think Explain why', { mode: 'auto', configThink: false }).think, false);
});

test('OutputReserveController starts at max and adapts from real completion counts', () => {
  const controller = new OutputReserveController({ min: 128, max: 1024 });
  assert.equal(controller.getReserve(), 1024);

  controller.recordCompletion(120);
  // ceil(120 * 1.5 + 64) = 244
  assert.equal(controller.getReserve(), 244);

  controller.recordCompletion(600);
  // ewma = 0.4*600 + 0.6*120 = 312 -> ceil(312 * 1.5 + 64) = 532
  assert.equal(controller.getReserve(), 532);

  controller.recordCompletion(10);
  // ewma = 0.4*10 + 0.6*312 = 191.2 -> ceil(191.2 * 1.5 + 64) = 351
  assert.equal(controller.getReserve(), 351);

  controller.reset();
  assert.equal(controller.getReserve(), 1024);
});

test('OutputReserveController clamps to min and max', () => {
  const controller = new OutputReserveController({ min: 128, max: 1024 });
  controller.recordCompletion(5);
  assert.equal(controller.getReserve(), 128);

  controller.recordCompletion(5000);
  assert.equal(controller.getReserve(), 1024);

  assert.throws(() => new OutputReserveController({ min: 200, max: 100 }));
});

test('OutputReserveController keeps a thinking floor separate from short plain replies', () => {
  const controller = new OutputReserveController({ min: 128, max: 1024 });

  // Short non-thinking reply shrinks the plain reserve, but must not starve
  // the next thinking turn (thinking tokens are counted in eval_count).
  controller.recordCompletion(15, false);
  assert.equal(controller.getReserve(false), 128);
  assert.equal(controller.getReserve(true), 1024);

  // Thinking turns adapt from their own completions, still above the floor.
  controller.recordCompletion(700, true);
  assert.equal(controller.getReserve(true), 1024);
  assert.equal(controller.getReserve(false), 128);

  // Repeated short thinking completions settle above the 512-token thinking floor.
  controller.recordCompletion(10, true);
  controller.recordCompletion(10, true);
  controller.recordCompletion(10, true);
  assert.equal(controller.getReserve(true), 512);

  controller.reset();
  assert.equal(controller.getReserve(true), 1024);
  assert.equal(controller.getReserve(false), 1024);
});
