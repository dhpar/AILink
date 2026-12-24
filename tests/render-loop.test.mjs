import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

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

  return spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', component],
    { cwd: process.cwd(), encoding: 'utf8', timeout: 5000 },
  );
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
