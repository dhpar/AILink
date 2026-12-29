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

test('header is full width, left-aligned, centered, and context panel sits beside the chat', () => {
  const result = runInline(`
    import React from 'react';
    import { PassThrough } from 'node:stream';
    import { render } from 'ink';
    import { ChatView } from './src/App.tsx';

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
      charsPerToken: 3.5, calibrationSamples: 0,
    };
    const base = { isLoading: false, error: null, input: '', lastThinking: '', thinkMode: 'auto', usage };
    const turn = (q, a) => [
      { role: 'user', content: q },
      { role: 'assistant', content: a },
    ];
    const props = (messages) => ({
      model: { ...base, messages },
      modelName: 'gemma4:e2b-it-qat',
      numCtx: 4096,
    });

    const app = render(React.createElement(ChatView, props(turn('FIRST QUESTION', 'FIRST ANSWER'))), {
      stdin, stdout, stderr, interactive: true,
    });

    app.rerender(React.createElement(ChatView, props([
      ...turn('FIRST QUESTION', 'FIRST ANSWER'),
      ...turn('SECOND QUESTION', 'SECOND ANSWER'),
    ])));

    setTimeout(() => {
      app.cleanup();
      process.stdout.write(JSON.stringify({ output }));
      process.exit(0);
    }, 150);
  `);

  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);

  const { output } = JSON.parse(result.stdout);
  // Keep only the final redrawn frame after Ink's cursor-erase sequences.
  const lastClear = output.lastIndexOf('\x1b[G');
  const frame = lastClear === -1 ? output : output.slice(lastClear);
  for (const label of ['FIRST QUESTION', 'FIRST ANSWER', 'SECOND QUESTION', 'SECOND ANSWER']) {
    assert.equal((frame.match(new RegExp(label, 'g')) ?? []).length, 1, `${label} must appear once in the chat`);
  }

  // Strip Ink's cursor-movement ANSI sequences before comparing visual columns.
  const lines = output.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split('\n');
  const frameLines = frame.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split('\n');
  const doubleTops = lines.filter((line) => line.startsWith(' ╔') && line.endsWith('╗'));
  assert.equal(doubleTops.length, 2, 'title bar and shortcut bar must each render once');
  for (const top of doubleTops) {
    assert.equal(top.indexOf('╔'), 1, 'header must share the main pane left inset');
    assert.equal(top.indexOf('╗'), 98, 'title and shortcut bars must span the viewport minus one column of padding on each side');
  }

  const mainLeft = lines.find((line) => line.startsWith(' ┌'));
  assert.ok(mainLeft, 'main pane must share the same one-column left inset');
  assert.equal(lines.indexOf(doubleTops[0]), 0);
  assert.equal(doubleTops[0].indexOf('╔'), mainLeft.indexOf('┌'), 'header must align on the left with the app');

  const title = 'AILink · gemma4:e2b-it-qat · num_ctx 4096';
  const titleLine = lines.find((line) => line.includes(title));
  assert.ok(titleLine, 'title bar must show the model and context limit');
  const leftPad = titleLine.indexOf(title) - titleLine.indexOf('║') - 1;
  const rightPad = titleLine.lastIndexOf('║') - (titleLine.indexOf(title) + title.length);
  assert.ok(Math.abs(leftPad - rightPad) <= 1, `title must be centered (${leftPad} left vs ${rightPad} right)`);

  const contextLine = frameLines.find((line) => line.includes('CONTEXT 3%'));
  assert.ok(contextLine, 'context panel must stay visible beside the chat');
  const chatTop = frameLines.find((line) => line.startsWith(' ┌'));
  assert.ok(chatTop, 'chat column must render');
  const sidebarLeft = contextLine.lastIndexOf('│', contextLine.indexOf('CONTEXT 3%'));
  assert.ok(
    sidebarLeft > chatTop.indexOf('┐'),
    'context panel must be in a right-hand sidebar, not below the chat',
  );
  assert.match(frameLines.join('\n'), /hist 2944/);
  assert.match(frameLines.join('\n'), /rep 1024/);
  assert.match(frameLines.join('\n'), /frame 128 = 4096/);

  const findPanelTop = (label) => lines.findIndex(
    (line, i) => line.includes('┌') && line.includes('┐') && lines[i + 2]?.includes(label),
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

