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
    import { render, Box } from 'ink';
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

    const app = render(React.createElement(Box, {
      flexDirection: 'column',
      width: '100%',
      height: 24,
    }, React.createElement(Main, {
      model: {
        messages: [
          { role: 'user', content: 'test prompt' },
          { role: 'assistant', content: ${JSON.stringify(response)} },
        ],
        isLoading: ${isLoading},
        error: null,
        input: '',
      },
    })), { stdin, stdout, stderr, interactive: false });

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

test('header sits in the chat column and context panel fills the full-height right sidebar', () => {
  const result = runInline(`
    import React from 'react';
    import { PassThrough } from 'node:stream';
    import { render } from 'ink';
    import { ChatView } from './src/App.tsx';

    const stdout = new PassThrough();
    stdout.setMaxListeners(50);
    stdout.isTTY = true;
    stdout.columns = 100;
    stdout.rows = 80;
    const writes = [];
    const write = stdout.write.bind(stdout);
    stdout.write = (chunk, ...rest) => {
      writes.push(String(chunk));
      return write(chunk, ...rest);
    };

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
      model: { ...base, messages, lastThinking: 'checking the answer' },
      modelName: 'gemma4:e2b-it-qat',
      numCtx: 4096,
    });

    const app = render(React.createElement(ChatView, props(turn('FIRST QUESTION', 'FIRST ANSWER'))), {
      stdin, stdout, stderr, interactive: true, patchConsole: false,
    });

    setTimeout(() => {
      app.rerender(React.createElement(ChatView, props([
        ...turn('FIRST QUESTION', 'FIRST ANSWER'),
        { role: 'user', content: 'SECOND QUESTION' },
        { role: 'assistant', content: 'SECOND ANSWER', thinking: 'checking the answer' },
      ])));
    }, 100);

    setTimeout(() => {
      app.cleanup();
      const frames = writes.filter((chunk) => chunk.includes('CONTEXT'));
      const finalFrame = frames.at(-1) ?? '';
      process.stdout.write(JSON.stringify({ output: writes.join(''), finalFrame }));
      process.exit(0);
    }, 500);
  `);

  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);

  const { finalFrame } = JSON.parse(result.stdout);
  const stripAnsi = (text) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
  const frame = stripAnsi(finalFrame);
  for (const label of ['FIRST QUESTION', 'FIRST ANSWER', 'SECOND QUESTION', 'SECOND ANSWER']) {
    assert.equal((frame.match(new RegExp(label, 'g')) ?? []).length, 1, `${label} must appear once in the chat`);
  }

  // Strip Ink's cursor-movement ANSI sequences before comparing visual columns.
  const frameLines = frame.split('\n');
  const doubleTops = frameLines.filter((line) => line.startsWith(' ╔') && line.includes('╗'));
  assert.equal(doubleTops.length, 2, 'title bar and shortcut bar must each render once');
  for (const top of doubleTops) {
    assert.equal(top.indexOf('╔'), 1, 'header must share the chat column left inset');
    assert.equal(top.indexOf('╗'), 73, 'header must stop at the right edge of the chat column');
    assert.ok(
      top.indexOf('┌') === 75 || top.indexOf('│') === 75,
      'full-height sidebar border must start one column after the header',
    );
    assert.ok(
      top.indexOf('┐') === 98 || top.lastIndexOf('│') === 98,
      'sidebar must span the viewport minus one column of right padding',
    );
  }

  const mainLeft = frameLines.find((line) => line.startsWith(' ┌'));
  assert.ok(mainLeft, 'chat column must render');
  assert.equal(frameLines.indexOf(doubleTops[0]), 0);
  assert.equal(doubleTops[0].indexOf('╔'), mainLeft.indexOf('┌'), 'header must align on the left with the app');

  // Sidebar border must run from the very first row to the very last viewport row.
  const sidebarTop = frameLines[0];
  const sidebarBottom = frameLines.at(-1);
  assert.equal(sidebarTop.indexOf('┌'), 75, 'sidebar top border starts on row 0');
  assert.equal(sidebarBottom.indexOf('└'), 75, 'sidebar bottom border reaches the last viewport row');
  assert.equal(sidebarBottom.indexOf('┘'), 98);

  const title = 'AILink · gemma4:e2b-it-qat · num_ctx 4096';
  const titleLine = frameLines.find((line) => line.includes(title));
  assert.ok(titleLine, 'title bar must show the model and context limit');
  const leftPad = titleLine.indexOf(title) - titleLine.indexOf('║') - 1;
  const rightPad = titleLine.lastIndexOf('║') - (titleLine.indexOf(title) + title.length);
  assert.ok(Math.abs(leftPad - rightPad) <= 1, `title must be centered (${leftPad} left vs ${rightPad} right)`);

  const contextLine = frameLines.find((line) => line.includes('CONTEXT 3%'));
  assert.ok(contextLine, 'context panel must stay visible beside the chat');
  const sidebarLeft = contextLine.lastIndexOf('│', contextLine.indexOf('CONTEXT 3%'));
  assert.equal(sidebarLeft, 75, 'context panel must be inside the full-height right sidebar');
  const modelLine = frameLines.find((line) => line.includes('MODEL'));
  assert.ok(modelLine, 'sidebar must show the active model');
  assert.ok(modelLine.indexOf('MODEL') > 75, 'model label must be inside the sidebar');
  assert.match(frameLines.join('\n'), /│ gemma4:e2b-it-qat/);
  assert.match(frameLines.join('\n'), /hist 2944/);
  assert.match(frameLines.join('\n'), /rep 1024/);
  assert.match(frameLines.join('\n'), /frame 128 = 4096/);

  const findPanelTops = (label) => frameLines.reduce((rows, line, i) => {
    if (line.includes('┌') && line.includes('┐') && frameLines[i + 2]?.includes(label)) {
      rows.push(i);
    }
    return rows;
  }, []);
  const assistantTops = findPanelTops('Assistant');
  const [thinkingTop] = findPanelTops('Thinking');
  assert.equal(assistantTops.length, 2);
  assert.notEqual(thinkingTop, undefined);
  assert.ok(
    assistantTops.includes(thinkingTop),
    'Assistant and Thinking panels must start on the same row',
  );
});

test('sidebar stays fixed in the full-viewport layout while long chat history scrolls', () => {
  const result = runInline(`
    import React from 'react';
    import { PassThrough } from 'node:stream';
    import { render } from 'ink';
    import { ChatView } from './src/App.tsx';

    const stdout = new PassThrough();
    stdout.setMaxListeners(100);
    stdout.isTTY = true;
    stdout.columns = 100;
    stdout.rows = 40;
    const frames = [];
    const write = stdout.write.bind(stdout);
    stdout.write = (chunk, ...rest) => {
      const text = String(chunk);
      if (text.includes('CONTEXT 3%')) frames.push(text);
      return write(chunk, ...rest);
    };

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
    const messages = [];
    const messageMetrics = [];
    for (let i = 1; i <= 12; i++) {
      messages.push({ role: 'user', content: 'QUESTION ' + i });
      messages.push({ role: 'assistant', content: 'ANSWER ' + i });
      messageMetrics.push({ tokens: 12, chars: 13 });
      messageMetrics.push({ tokens: 10, chars: 11 });
    }
    const model = {
      messages, isLoading: false, error: null, input: 'draft',
      lastThinking: '', thinkMode: 'auto', usage, messageMetrics,
      attempt: 1, retriesUsed: 0, maxRetries: 1,
      inputTokens: 5, inputChars: 5,
      inputTokenLimit: 2944, inputCharLimit: 10290,
      replyTokenLimit: 1024, replyCharLimit: 3570,
    };

    const app = render(React.createElement(ChatView, {
      model, modelName: 'gemma4:e2b-it-qat', numCtx: 4096,
    }), { stdin, stdout, stderr, interactive: true, patchConsole: false });

    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const latestFrame = () => frames.at(-1) ?? '';

    (async () => {
      await wait(500);
      const initial = latestFrame();
      stdin.write('\\x1b[5~'); // PageUp
      await wait(300);
      const pageUp = latestFrame();
      stdin.write('\\x1b[H'); // Home
      await wait(300);
      const home = latestFrame();
      stdin.write('\\x1b[F'); // End
      await wait(300);
      const end = latestFrame();
      app.cleanup();
      process.stdout.write(JSON.stringify({ initial, pageUp, home, end }));
      process.exit(0);
    })();
  `);

  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);

  const frames = JSON.parse(result.stdout);
  const stripAnsi = (text) => text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
  const stripWidth = (line) => line.slice(0, 100).trimEnd();
  const sidebarGeometry = (frame) => {
    const lines = stripAnsi(frame).split('\n');
    const contextRow = lines.findIndex((line) => line.includes('CONTEXT 3%'));
    assert.notEqual(contextRow, -1, 'context sidebar must be visible');
    const contextLine = lines[contextRow];
    const sidebarLeft = contextLine.lastIndexOf('│', contextLine.indexOf('CONTEXT 3%'));
    assert.ok(sidebarLeft > 60, 'sidebar must sit on the right of the chat column');
    return {
      contextRow,
      sidebarLeft,
      title: stripWidth(lines[0]),
      shortcut: stripWidth(lines[4]),
      inputTop: stripWidth(lines.find((line) => line.includes('~5/2944 tok')) ?? ''),
      sidebar: stripWidth(contextLine.slice(sidebarLeft)),
    };
  };

  const initialLines = stripAnsi(frames.initial).split('\n');
  assert.ok(frames.initial.includes('CONTEXT 3%'), 'sidebar must be in the initial frame');
  assert.ok(frames.initial.includes('ANSWER 12'), 'newest message must be visible at the bottom');
  assert.doesNotMatch(initialLines.join('\n'), /QUESTION 1\b/, 'oldest messages start out of view');
  assert.match(frames.initial, /▲ older messages · PgUp/);
  assert.match(frames.initial, /~5\/2944 tok/, 'active input stays pinned at the bottom');

  const initialGeometry = sidebarGeometry(frames.initial);
  assert.doesNotMatch(frames.initial, /▼ newer messages · PgDn/);

  assert.ok(frames.pageUp.includes('CONTEXT 3%'), 'sidebar stays visible after PageUp');
  assert.match(frames.pageUp, /▼ newer messages · PgDn/);
  assert.deepEqual(sidebarGeometry(frames.pageUp), initialGeometry, 'PageUp must not move the sidebar or input');

  assert.ok(frames.home.includes('CONTEXT 3%'), 'sidebar stays visible at the oldest message');
  assert.match(stripAnsi(frames.home), /QUESTION 1\b/);
  assert.match(frames.home, /▼ newer messages · PgDn/);
  assert.deepEqual(sidebarGeometry(frames.home), initialGeometry, 'Home must not move the sidebar or input');

  assert.ok(frames.end.includes('CONTEXT 3%'), 'sidebar stays visible after End');
  assert.match(frames.end, /ANSWER 12/);
  assert.doesNotMatch(frames.end, /▼ newer messages · PgDn/);
  assert.deepEqual(sidebarGeometry(frames.end), initialGeometry, 'End must not move the sidebar or input');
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

