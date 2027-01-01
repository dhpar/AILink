import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { FakeOllamaServer } from '../helpers/mock-ollama.ts';
import { SCENARIOS } from '../helpers/fixtures.ts';
import { startPty } from '../helpers/pty.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const builtApp = resolve(root, 'dist/index.js');

function assertFullHeightSidebar(frame) {
  const clean = frame.replace(/\r/g, '');
  const lines = clean.split('\n').filter((line) => line.length > 0);
  assert.ok(lines.length >= 20, `expected a full viewport frame, got ${lines.length} lines`);
  assert.equal(lines[0].indexOf('┌'), 75, 'sidebar top border must start on the first row');
  assert.equal(lines[0].indexOf('┐'), 98, 'sidebar top border must reach the right edge');
  assert.equal(lines.at(-1).indexOf('└'), 75, 'sidebar bottom border must reach the last row');
  assert.equal(lines.at(-1).indexOf('┘'), 98);
  assert.match(clean, /│ MODEL\s+│/);
  assert.match(clean, /│ gemma4:e2b-it-qat\s+│/);
  assert.match(clean, /│ CONTEXT/);
}

test('agent e2e: seeded conversation, sidebar, think/clear commands, and clean quit', { timeout: 60_000 }, async () => {
  assert.ok(existsSync(builtApp), 'run `npm run build` before e2e tests');
  const server = await FakeOllamaServer.start({
    scenarios: [
      SCENARIOS.plain,
      SCENARIOS.unicode,
      SCENARIOS.plain,
    ],
  });
  const pty = await startPty('stty cols 100 rows 30; node dist/index.js', {
    cwd: root,
    env: { OLLAMA_HOST: server.url, AILINK_MODEL: 'gemma4:e2b-it-qat' },
  });

  try {
    await pty.waitFor('MODEL');
    await pty.waitFor('CONTEXT');
    assertFullHeightSidebar(pty.latestFrame());

    // Send a real prompt through the PTY and assert the seeded reply renders.
    await pty.submit('How far is the sun?');
    await pty.waitFor('149.6 million km', 20_000);
    assertFullHeightSidebar(pty.latestFrame());

    // Session command must not send a chat request.
    const chatsBeforeThink = server.getRequests('/api/chat').length;
    await pty.submit(':think');
    await pty.waitFor('think (on)', 10_000);
    assert.equal(server.getRequests('/api/chat').length, chatsBeforeThink);

    await pty.submit(':clear');
    await pty.waitUntil((frame) => !frame.includes('149.6 million km'), 10_000);
    assert.doesNotMatch(pty.latestFrame(), /149\.6 million km/, ':clear must wipe history');

    await pty.submit(':q');
    assert.equal(await pty.waitForExit(10_000), 0, 'TUI must exit cleanly on :q');
    assert.ok(server.getRequests('/api/generate').length >= 1, 'startup warmup must run');
  } finally {
    await pty.stop();
    await server.stop();
  }
});

test('agent e2e: output guardrail error is shown and prompt is restored for editing', { timeout: 60_000 }, async () => {
  assert.ok(existsSync(builtApp), 'run `npm run build` before e2e tests');
  const server = await FakeOllamaServer.start({
    scenarios: [SCENARIOS.invalidJson, SCENARIOS.plain],
  });
  const pty = await startPty('stty cols 100 rows 30; node dist/index.js', {
    cwd: root,
    env: { OLLAMA_HOST: server.url, AILINK_MODEL: 'gemma4:e2b-it-qat', AILINK_OUTPUT_RETRIES: '0' },
  });

  try {
    await pty.waitFor('MODEL', 15_000);
    await pty.submit('Give me a valid answer');
    await pty.waitUntil(
      (frame) => frame.includes('Output guardrail rejected') && frame.includes('Give me a valid answer'),
      20_000,
    );
    const frame = pty.latestFrame();
    assert.match(frame, /Give me a valid answer/, 'rejected prompt must be restored in the input box');
    assertFullHeightSidebar(frame);

    // Resubmitting succeeds on the next seeded response.
    await pty.submit('');
    await pty.waitFor('149.6 million km', 20_000);
    await pty.submit(':q');
    assert.equal(await pty.waitForExit(10_000), 0);
  } finally {
    await pty.stop();
    await server.stop();
  }
});
