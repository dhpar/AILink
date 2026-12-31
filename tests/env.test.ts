import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadConfig } from '../src/config.js';
import { loadEnvFile, parseEnvFile } from '../src/env.js';

test('parseEnvFile handles comments, export, quotes, and inline comments', () => {
  const parsed = parseEnvFile(`
    # leading comment
    AILINK_MODEL=qwen3.5:latest
    export AILINK_KEEP_ALIVE="30m"
    AILINK_THINK='false' # disabled
    NOT A VALID LINE
  `);
  assert.deepEqual(parsed, {
    AILINK_MODEL: 'qwen3.5:latest',
    AILINK_KEEP_ALIVE: '30m',
    AILINK_THINK: 'false',
  });
});

test('loadEnvFile provides defaults without overriding real environment variables', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ailink-env-'));
  const file = join(dir, '.env');
  writeFileSync(file, 'AILINK_MODEL=qwen3.5:latest\nAILINK_NUM_CTX=8192\n');
  const previous = {
    AILINK_MODEL: process.env.AILINK_MODEL,
    AILINK_NUM_CTX: process.env.AILINK_NUM_CTX,
  };
  try {
    delete process.env.AILINK_MODEL;
    process.env.AILINK_NUM_CTX = '2048';
    loadEnvFile(file);

    assert.equal(loadConfig().model, 'qwen3.5:latest');
    assert.equal(loadConfig().numCtx, 2048, 'real env var must beat .env');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
