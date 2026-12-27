import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

function runInline(component) {
  return spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', component],
    { cwd: process.cwd(), encoding: 'utf8', timeout: 15000 },
  );
}

function renderMain({ isLoading, response = '', columns = 80 }) {
  const component = `
    import React from 'react';
    import { PassThrough } from 'node:stream';
    import { render } from 'ink';
    import Main from './src/components/Pannels/Main.tsx';

    const stdout = new PassThrough();
    stdout.columns = ${columns};
    stdout.rows = 24;
    let output = '';
    stdout.on('data', (chunk) => output += chunk.toString());

    const stderr = new PassThrough();
    let errors = '';
    stderr.on('data', (chunk) => errors += chunk.toString());

    const stdin = new PassThrough();
    stdin.isTTY = true;
    stdin.setRawMode = () => {};

    const app = render(React.createElement(Main, {
      model: {
        messages: [
          { role: 'user', content: 'test prompt' },
          { role: 'assistant', content: ${JSON.stringify(response)} },
        ],
        isLoading: ${isLoading},
        error: null,
        input: '',
      },
    }), { stdin, stdout, stderr, interactive: false });

    setTimeout(() => {
      app.cleanup();
      process.stdout.write(JSON.stringify({ output, errors }));
      process.exit(0);
    }, 150);
  `;

  return runInline(component);
}

test('rendering a submitted prompt while the model is loading does not loop', () => {
  const result = renderMain({ isLoading: true });

  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(
    `${result.stdout}\n${result.stderr}`,
    /Too many re-renders/,
  );
});

test('renders the complete model response in an 80-column terminal', () => {
  const result = renderMain({
    isLoading: false,
    response: 'The model response is visible.',
  });

  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /The model response is visible\./);
});

test('completed history is printed once and assistant/thinking panels align', () => {
  const result = runInline(`
    import React from 'react';
    import { PassThrough } from 'node:stream';
    import { render } from 'ink';
    import Main from './src/components/Pannels/Main.tsx';

    const stdout = new PassThrough();
    stdout.columns = 100;
    stdout.rows = 24;
    let output = '';
    stdout.on('data', (chunk) => output += chunk.toString());

    const stderr = new PassThrough();
    const stdin = new PassThrough();
    stdin.isTTY = true;
    stdin.setRawMode = () => {};

    const usage = {
      limit: 4096, inputBudget: 2944, outputReserve: 1024,
      lastPromptTokens: 23, lastCompletionTokens: 120,
      projectedTokens: 1047, percentUsed: 3,
      droppedMessages: 0, truncatedMessages: 0,
    };
    const base = { isLoading: false, error: null, input: '', lastThinking: '', usage };
    const turn = (q, a) => [
      { role: 'user', content: q },
      { role: 'assistant', content: a },
    ];

    const app = render(React.createElement(Main, {
      model: { ...base, messages: turn('FIRST QUESTION', 'FIRST ANSWER') },
    }), { stdin, stdout, stderr, interactive: true });

    app.rerender(React.createElement(Main, {
      model: {
        ...base,
        messages: [
          ...turn('FIRST QUESTION', 'FIRST ANSWER'),
          ...turn('SECOND QUESTION', 'SECOND ANSWER'),
        ],
      },
    }));

    setTimeout(() => {
      app.cleanup();
      process.stdout.write(JSON.stringify({ output }));
      process.exit(0);
    }, 150);
  `);

  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);

  const { output } = JSON.parse(result.stdout);
  assert.equal((output.match(/FIRST QUESTION/g) ?? []).length, 1);
  assert.equal((output.match(/FIRST ANSWER/g) ?? []).length, 1);
  assert.equal((output.match(/SECOND QUESTION/g) ?? []).length, 1);
  assert.equal((output.match(/SECOND ANSWER/g) ?? []).length, 1);

  const lines = output.split('\n');
  const findPanelTop = (title) => lines.findIndex(
    (line, i) => line.includes('┌') && line.includes('┐') && lines[i + 2]?.includes(title),
  );
  const assistantTop = findPanelTop('Assistant');
  const thinkingTop = findPanelTop('Thinking');
  assert.notEqual(assistantTop, -1);
  assert.equal(assistantTop, thinkingTop, 'Assistant and Thinking panels must start on the same row');
});

test('boot screen renders an animated loading status', () => {
  const result = runInline(`
    import React from 'react';
    import { PassThrough } from 'node:stream';
    import { render } from 'ink';
    import BootScreen from './src/components/BootScreen.tsx';

    const stdout = new PassThrough();
    stdout.columns = 80;
    stdout.rows = 24;
    let output = '';
    stdout.on('data', (chunk) => output += chunk.toString());

    const stderr = new PassThrough();
    const stdin = new PassThrough();
    stdin.isTTY = true;
    stdin.setRawMode = () => {};

    const app = render(React.createElement(BootScreen, {
      phase: 'warming',
      status: 'Loading gemma4:e2b-it-qat into GPU memory...',
      error: null,
    }), { stdin, stdout, stderr, interactive: false });

    setTimeout(() => {
      app.cleanup();
      process.stdout.write(JSON.stringify({ output }));
      process.exit(0);
    }, 500);
  `);

  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const { output } = JSON.parse(result.stdout);
  assert.match(output, /Loading gemma4:e2b-it-qat into GPU memory\.\.\.+/);
});

