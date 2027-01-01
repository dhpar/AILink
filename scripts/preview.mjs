import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FakeOllamaServer } from '../tests/helpers/mock-ollama.ts';
import { PROD_LIKE_TURNS, SCENARIOS } from '../tests/helpers/fixtures.ts';
import { startPty } from '../tests/helpers/pty.ts';

const root = process.cwd();
const outDir = resolve(root, 'artifacts/pr-preview');
mkdirSync(outDir, { recursive: true });

const server = await FakeOllamaServer.start({
  scenarios: [
    ...PROD_LIKE_TURNS.map((turn, index) => ({
      content: turn.content,
      thinking: turn.thinking,
      toolCalls: index === 1 ? SCENARIOS.toolCall.toolCalls : undefined,
      promptTokens: turn.promptTokens,
      completionTokens: turn.completionTokens,
    })),
  ],
});

const pty = await startPty('stty cols 100 rows 34; node dist/index.js', {
  cwd: root,
  env: { OLLAMA_HOST: server.url, AILINK_MODEL: 'gemma4:e2b-it-qat' },
});

try {
  await pty.waitFor('MODEL', 15_000);
  for (const [index, turn] of PROD_LIKE_TURNS.entries()) {
    await pty.submit(turn.prompt);
    await pty.waitUntil(() => server.getRequests('/api/chat').length > index, 20_000);
    // Allow Ink to paint the streamed reply before snapshotting the final frame.
    await new Promise((resolve) => setTimeout(resolve, 400));
    assert.doesNotMatch(pty.latestFrame(), /Error:/, `seeded turn ${index + 1} failed in the TUI`);
  }
  const frame = pty.latestFrame().replace(/\r/g, '').split('\n').slice(0, 34).join('\n');
  writeFileSync(resolve(outDir, 'tui-preview.txt'), frame + '\n');
  writeFileSync(
    resolve(outDir, 'tui-preview.html'),
    '<!doctype html><meta charset="utf-8"><title>AILink PR TUI preview</title>' +
    `<style>body{background:#111;color:#ddd;font:14px/1.2 monospace;padding:16px}pre{margin:0}</style>` +
    `<pre>${frame.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>\n`,
  );
  await pty.submit(':q');
  await pty.waitForExit(5_000);
} finally {
  await pty.stop();
  await server.stop();
}

const tar = spawnSync('tar', ['-czf', resolve(outDir, 'dist.tar.gz'), '-C', root, 'dist']);
if (tar.status !== 0) throw new Error(`failed to package dist/: ${tar.stderr}`);

const coverageFile = resolve(root, 'artifacts/coverage.txt');
if (existsSync(coverageFile)) {
  const { copyFileSync } = await import('node:fs');
  copyFileSync(coverageFile, resolve(outDir, 'coverage.txt'));
}

writeFileSync(resolve(outDir, 'manifest.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  commit: process.env.GITHUB_SHA ?? 'local',
  pr: process.env.GITHUB_REF ?? 'local',
  model: 'gemma4:e2b-it-qat',
  files: existsSync(coverageFile) ? ['tui-preview.txt', 'tui-preview.html', 'dist.tar.gz', 'coverage.txt'] : ['tui-preview.txt', 'tui-preview.html', 'dist.tar.gz'],
}, null, 2) + '\n');

console.log(`PR preview written to ${outDir}`);
