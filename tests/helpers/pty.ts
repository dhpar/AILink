import { spawn, type ChildProcess } from 'node:child_process';

/**
 * Minimal PTY driver for Linux self-hosted runners using util-linux `script`.
 * Avoids native `node-pty` builds so CI stays cheap and dependency-free.
 */
export interface PtySession {
  readonly command: string;
  /** Raw transcript (ANSI included). */
  output: string;
  send(text: string): void;
  /** Type a line and press Enter as a separate write (Ink parses each stdin chunk as one keypress). */
  submit(line: string): Promise<void>;
  waitFor(matcher: string | RegExp, timeoutMs?: number): Promise<void>;
  waitUntil(predicate: (frame: string) => boolean, timeoutMs?: number): Promise<void>;
  waitForExit(timeoutMs?: number): Promise<number | null>;
  /** Latest Ink synchronized-update frame, with ANSI stripped. */
  latestFrame(): string;
  stop(): Promise<void>;
}

export function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b[()][A-Za-z0-9]/g, '');
}

export async function startPty(
  command: string,
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<PtySession> {
  const child: ChildProcess = spawn('script', ['-qec', command, '/dev/null'], {
    cwd: options.cwd ?? process.cwd(),
    env: { ...process.env, ...options.env, TERM: 'xterm-256color' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let output = '';
  let exited = false;
  const exitListeners: Array<() => void> = [];
  child.stdout?.on('data', (chunk) => { output += String(chunk); });
  child.stderr?.on('data', (chunk) => { output += String(chunk); });
  child.on('exit', () => {
    exited = true;
    for (const listener of exitListeners.splice(0)) listener();
  });
  child.on('error', () => {
    exited = true;
    for (const listener of exitListeners.splice(0)) listener();
  });

  const session: PtySession = {
    command,
    get output() { return output; },
    send(text: string) {
      if (!exited) child.stdin?.write(text);
    },
    async submit(line: string) {
      if (line) session.send(line);
      await new Promise((resolve) => setTimeout(resolve, 60));
      session.send('\r');
    },
    async waitFor(matcher, timeoutMs = 15_000) {
      const start = Date.now();
      const matches = (text: string) =>
        typeof matcher === 'string' ? text.includes(matcher) : matcher.test(text);
      while (Date.now() - start < timeoutMs) {
        if (matches(output)) return;
        if (exited) throw new Error(`PTY exited before ${matcher} appeared:\n${stripAnsi(output).slice(-2000)}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`Timed out waiting for ${matcher}.\n${stripAnsi(output).slice(-2000)}`);
    },
    async waitUntil(predicate, timeoutMs = 15_000) {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (predicate(session.latestFrame())) return;
        if (exited) throw new Error(`PTY exited before predicate matched:\n${session.latestFrame().slice(-2000)}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`Timed out waiting for predicate.\n${session.latestFrame().slice(-2000)}`);
    },
    async waitForExit(timeoutMs = 5_000) {
      if (!exited) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, timeoutMs);
          timer.unref?.();
          exitListeners.push(() => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      return child.exitCode;
    },
    latestFrame() {
      const frames = output.split(/\x1b\[\?2026h|\x1b\[\?1049h/);
      return stripAnsi(frames.at(-1) ?? output);
    },
    async stop() {
      if (!exited) {
        session.send('\x03'); // Ctrl+C
        await session.waitForExit();
        if (!exited) child.kill('SIGKILL');
      }
    },
  };
  return session;
}
